import { app, nativeTheme, safeStorage } from 'electron';
import { join } from 'node:path';
import type { ProviderHealth, ProviderId } from '../../../shared/types/provider.cjs';
import { TestChatService } from '../../chat/test-chat.cjs';
import { ConnectionMonitor } from '../../connector/connection-monitor.cjs';
import { ConnectorCore } from '../../connector/connector-core.cjs';
import { UnifiedApiServer } from '../../connector/unified-api-server.cjs';
import { ProviderCatalogStore, ProviderKeyStore, ProviderRegistryStore } from '../../providers/index.cjs';
import {
  ClientProfileStore,
  ConnectorSettingsStore,
  ModelAliasStore,
  ResourceUsageStore,
} from '../../storage/connector-stores.cjs';
import { buildConnectorSnapshot, registerConnectorIpc } from '../ipc/connector-ipc.cjs';
import { registerEditMenu } from '../menus/desktop-menus.cjs';
import { registerAppProtocol } from '../protocol/app-protocol.cjs';
import { createMainWindow } from '../windows/main-window.cjs';
import { loadInitialPage } from '../windows/window-startup.cjs';
import { WindowState } from '../windows/window-state.cjs';
import { appPaths, pageUrl, publicVersion } from './app-paths.cjs';
import { ConnectorTray } from './tray.cjs';

/** Loads persisted stores, boots ConnectorCore + UnifiedApiServer, and opens the main window + System Tray. */
export async function openWindow(): Promise<void> {
  const dataDir = app.getPath('userData');
  const settings = new ConnectorSettingsStore(join(dataDir, 'connector-settings.json'));
  const registry = new ProviderRegistryStore(join(dataDir, 'providers.json'));
  const catalog = new ProviderCatalogStore(join(dataDir, 'provider-models.json'));
  const keys = new ProviderKeyStore(dataDir, safeStorage);
  const aliases = new ModelAliasStore(join(dataDir, 'model-aliases.json'));
  const clients = new ClientProfileStore(join(dataDir, 'client-profiles.json'));
  const usage = new ResourceUsageStore(join(dataDir, 'usage-stats.json'));

  await Promise.all([
    settings.load(),
    registry.load(),
    catalog.load(),
    aliases.load(),
    clients.load(),
    usage.load(),
  ]);

  nativeTheme.themeSource = settings.get().theme;

  const monitor = new ConnectionMonitor();
  const core = new ConnectorCore(registry, catalog, keys, settings, aliases, clients, usage, monitor);
  const apiServer = new UnifiedApiServer(core, publicVersion);
  const testChat = new TestChatService(core);
  const providerHealth = new Map<ProviderId, ProviderHealth>();

  if (settings.get().api.autoStart) {
    await apiServer.start().catch((err: unknown) => {
      console.error('Could not auto-start UnifiedApiServer:', err);
    });
  }

  const view = new WindowState(join(dataDir, 'window-state.json'));
  const { window, bounds } = createMainWindow(view);
  registerAppProtocol(appPaths.frontend, appPaths.shared);

  const sendToRenderer = (channel: string, payload: unknown): void => {
    if (!window.isDestroyed() && window.webContents.getURL() === pageUrl) {
      window.webContents.send(channel, payload);
    }
  };

  let isQuitting = false;
  let tray: ConnectorTray | undefined;

  const ipcCtx = {
    window,
    pageUrl,
    version: publicVersion,
    core,
    apiServer,
    testChat,
    providerHealth,
    sendToRenderer,
    onApiStateChanged: () => tray?.refresh(),
  };

  registerConnectorIpc(ipcCtx);

  const pushState = async () => {
    tray?.refresh();
    sendToRenderer('connector:state-changed', await buildConnectorSnapshot(ipcCtx));
  };

  const shutdownAndQuit = () => {
    if (isQuitting) return;
    isQuitting = true;
    unsubscribeMonitor();
    testChat.stopAll();
    tray?.destroy();
    void apiServer.stop().finally(() => app.quit());
  };

  tray = new ConnectorTray({
    iconPath: appPaths.icon,
    window,
    getApiStatus: () => apiServer.status(),
    onStartApi: async () => {
      await apiServer.start().catch(() => undefined);
      await pushState();
    },
    onStopApi: async () => {
      await apiServer.stop().catch(() => undefined);
      await pushState();
    },
    onQuit: shutdownAndQuit,
  });

  const unsubscribeMonitor = monitor.subscribe((event) => {
    sendToRenderer('connector:connection-event', event);
  });

  const focusMainWindow = () => {
    if (window.isDestroyed()) return;
    if (window.isMinimized()) window.restore();
    window.show();
    window.focus();
  };
  app.on('second-instance', focusMainWindow);

  window.on('close', (event) => {
    if (!isQuitting && settings.get().minimizeToTray) {
      event.preventDefault();
      window.hide();
    }
  });

  app.on('before-quit', () => {
    if (isQuitting) return;
    isQuitting = true;
    unsubscribeMonitor();
    testChat.stopAll();
    tray?.destroy();
    void apiServer.stop();
  });

  window.once('closed', () => {
    app.removeListener('second-instance', focusMainWindow);
    unsubscribeMonitor();
    testChat.stopAll();
    tray?.destroy();
    void apiServer.stop();
  });

  registerEditMenu(window, pageUrl);
  await loadInitialPage(window, pageUrl);
  if (!window.isDestroyed()) {
    if (view.maximized) window.maximize();
    view.bind(window, view.bounds && bounds);
  }
}
