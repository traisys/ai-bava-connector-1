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
import { registerConnectorIpc } from '../ipc/connector-ipc.cjs';
import { registerEditMenu } from '../menus/desktop-menus.cjs';
import { registerAppProtocol } from '../protocol/app-protocol.cjs';
import { createMainWindow } from '../windows/main-window.cjs';
import { loadInitialPage } from '../windows/window-startup.cjs';
import { WindowState } from '../windows/window-state.cjs';
import { appPaths, pageUrl, publicVersion } from './app-paths.cjs';

/** Loads persisted stores, boots ConnectorCore + UnifiedApiServer, and opens the main window. */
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

  const unsubscribeMonitor = monitor.subscribe((event) => {
    sendToRenderer('connector:connection-event', event);
  });

  registerConnectorIpc({
    window,
    pageUrl,
    version: publicVersion,
    core,
    apiServer,
    testChat,
    providerHealth,
    sendToRenderer,
  });

  const focusMainWindow = () => {
    if (window.isDestroyed()) return;
    if (window.isMinimized()) window.restore();
    window.focus();
  };
  app.on('second-instance', focusMainWindow);

  let shuttingDown = false;
  app.on('before-quit', () => {
    if (shuttingDown) return;
    shuttingDown = true;
    unsubscribeMonitor();
    testChat.stopAll();
    void apiServer.stop();
  });

  window.once('closed', () => {
    app.removeListener('second-instance', focusMainWindow);
    unsubscribeMonitor();
    testChat.stopAll();
    void apiServer.stop();
  });

  registerEditMenu(window, pageUrl);
  await loadInitialPage(window, pageUrl);
  if (!window.isDestroyed()) {
    if (view.maximized) window.maximize();
    view.bind(window, view.bounds && bounds);
  }
}
