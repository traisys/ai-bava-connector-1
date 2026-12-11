import { ipcMain, nativeTheme, type BrowserWindow, type IpcMainInvokeEvent } from 'electron';
import type {
  ConnectorSnapshot,
  ModelProbeResponse,
  ProviderKeyResult,
  ProviderMutationResult,
  ProviderTestResult,
} from '../../../shared/contracts/connector-api.cjs';
import type {
  AddProviderInput,
  ProviderHealth,
  ProviderId,
  ProviderLimitsResult,
  UpdateProviderInput,
} from '../../../shared/types/provider.cjs';
import type {
  ApiServerConfig,
  ModelCurationConfig,
  TestChatRequest,
  ThemeSource,
} from '../../../shared/types/connector.cjs';
import { ChatError, isRecord } from '../../../shared/utils/errors.cjs';
import {
  providerPresets,
  queryProviderLimits,
  testProviderConnection,
} from '../../providers/index.cjs';
import type { ConnectorCore } from '../../connector/connector-core.cjs';
import type { UnifiedApiServer } from '../../connector/unified-api-server.cjs';
import type { TestChatService } from '../../chat/test-chat.cjs';

export interface ConnectorIpcContext {
  window: BrowserWindow;
  pageUrl: string;
  version: string;
  core: ConnectorCore;
  apiServer: UnifiedApiServer;
  testChat: TestChatService;
  providerHealth: Map<ProviderId, ProviderHealth>;
  sendToRenderer: (channel: string, payload: unknown) => void;
  onApiStateChanged?: () => void;
}

function validateIpc(event: IpcMainInvokeEvent, ctx: ConnectorIpcContext, args: unknown[], expected: number): void {
  if (event.sender !== ctx.window.webContents ||
      event.senderFrame !== ctx.window.webContents.mainFrame ||
      event.senderFrame?.url !== ctx.pageUrl ||
      args.length !== expected) {
    throw new ChatError('Invalid connector IPC request.');
  }
}

export async function buildConnectorSnapshot(ctx: ConnectorIpcContext): Promise<ConnectorSnapshot> {
  const providers = ctx.core.registry.summaries();
  const providerIds = providers.map((p) => p.id);
  const providerKeys = await ctx.core.keys.statuses(providers);
  const providerHealth: Record<string, ProviderHealth> = Object.fromEntries(
    providerIds.map((id) => [id, ctx.providerHealth.get(id) ?? { status: 'idle' as const }]),
  );
  const exposed = ctx.core.listExposedModels();

  return {
    version: ctx.version,
    settings: ctx.core.settings.get(),
    apiStatus: ctx.apiServer.status(),
    providers,
    providerPresets,
    providerKeys,
    providerHealth,
    providerConnections: ctx.core.catalog.connections(providerIds),
    models: ctx.core.catalog.entries(providerIds),
    exposedModelIds: exposed.map((m) => m.id),
    aliases: ctx.core.aliases.list(),
    clients: ctx.core.clients.list(),
    activeConnections: ctx.core.monitor.activeList(),
    recentConnections: ctx.core.monitor.recentList(),
    usage: ctx.core.usage.snapshot(),
  };
}

export function registerConnectorIpc(ctx: ConnectorIpcContext): void {
  const pushSnapshot = async (): Promise<ConnectorSnapshot> => {
    ctx.onApiStateChanged?.();
    const snap = await buildConnectorSnapshot(ctx);
    ctx.sendToRenderer('connector:state-changed', snap);
    return snap;
  };

  ipcMain.handle('connector:get-snapshot', (event, ...args: unknown[]) => {
    validateIpc(event, ctx, args, 0);
    return buildConnectorSnapshot(ctx);
  });

  ipcMain.handle('connector:start-api', async (event, ...args: unknown[]) => {
    validateIpc(event, ctx, args, 0);
    await ctx.apiServer.start();
    return pushSnapshot();
  });

  ipcMain.handle('connector:stop-api', async (event, ...args: unknown[]) => {
    validateIpc(event, ctx, args, 0);
    await ctx.apiServer.stop();
    return pushSnapshot();
  });

  ipcMain.handle('connector:update-api-config', async (event, ...args: unknown[]) => {
    validateIpc(event, ctx, args, 1);
    if (!isRecord(args[0])) throw new ChatError('Invalid API server configuration.');
    const wasRunning = ctx.apiServer.status().running;
    await ctx.core.settings.updateApi(args[0] as Partial<ApiServerConfig>);
    if (wasRunning) await ctx.apiServer.restart();
    return pushSnapshot();
  });

  ipcMain.handle('connector:set-theme', async (event, ...args: unknown[]) => {
    validateIpc(event, ctx, args, 1);
    const updated = await ctx.core.settings.setTheme(args[0] as ThemeSource);
    nativeTheme.themeSource = updated.theme;
    return pushSnapshot();
  });

  ipcMain.handle('connector:set-minimize-to-tray', async (event, ...args: unknown[]) => {
    validateIpc(event, ctx, args, 1);
    await ctx.core.settings.setMinimizeToTray(Boolean(args[0]));
    return pushSnapshot();
  });

  ipcMain.handle('connector:set-default-test-model', async (event, ...args: unknown[]) => {
    validateIpc(event, ctx, args, 1);
    if (typeof args[0] !== 'string') throw new ChatError('Invalid model identifier.');
    await ctx.core.settings.setDefaultTestModel(args[0]);
    return pushSnapshot();
  });

  ipcMain.handle('connector:add-provider', async (event, ...args: unknown[]): Promise<ProviderMutationResult> => {
    validateIpc(event, ctx, args, 1);
    try {
      const added = await ctx.core.registry.add(args[0] as AddProviderInput);
      ctx.providerHealth.set(added.id, { status: 'idle' });
      const snapshot = await pushSnapshot();
      const provider = snapshot.providers.find((p) => p.id === added.id);
      return { ok: true, ...(provider ? { provider } : {}), snapshot };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : 'Could not add provider.' };
    }
  });

  ipcMain.handle('connector:update-provider', async (event, ...args: unknown[]): Promise<ProviderMutationResult> => {
    validateIpc(event, ctx, args, 1);
    try {
      const updated = await ctx.core.registry.update(args[0] as UpdateProviderInput);
      const snapshot = await pushSnapshot();
      const provider = snapshot.providers.find((p) => p.id === updated.id);
      return { ok: true, ...(provider ? { provider } : {}), snapshot };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : 'Could not update provider.' };
    }
  });

  ipcMain.handle('connector:remove-provider', async (event, ...args: unknown[]): Promise<ProviderMutationResult> => {
    validateIpc(event, ctx, args, 1);
    const providerId = typeof args[0] === 'string' ? args[0] : '';
    try {
      await ctx.core.keys.remove(providerId);
      await ctx.core.catalog.removeProvider(providerId);
      await ctx.core.registry.remove(providerId);
      ctx.providerHealth.delete(providerId);
      return { ok: true, snapshot: await pushSnapshot() };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : 'Could not remove provider.' };
    }
  });

  ipcMain.handle('connector:set-provider-key', async (event, ...args: unknown[]): Promise<ProviderKeyResult> => {
    validateIpc(event, ctx, args, 2);
    const providerId = typeof args[0] === 'string' ? args[0] : '';
    const apiKey = typeof args[1] === 'string' ? args[1] : '';
    const target = ctx.core.registry.get(providerId);
    if (!target) return { ok: false, error: 'Provider not found.' };
    try {
      const keyStore = ctx.core.keys.for(target.id, target.name);
      await keyStore.replace(apiKey);
      return { ok: true, status: await keyStore.status(), snapshot: await pushSnapshot() };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : 'Could not save API key.' };
    }
  });

  ipcMain.handle('connector:remove-provider-key', async (event, ...args: unknown[]): Promise<ProviderKeyResult> => {
    validateIpc(event, ctx, args, 1);
    const providerId = typeof args[0] === 'string' ? args[0] : '';
    const target = ctx.core.registry.get(providerId);
    if (!target) return { ok: false, error: 'Provider not found.' };
    try {
      const keyStore = ctx.core.keys.for(target.id, target.name);
      await keyStore.remove();
      ctx.providerHealth.set(target.id, { status: 'idle' });
      return { ok: true, status: await keyStore.status(), snapshot: await pushSnapshot() };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : 'Could not remove API key.' };
    }
  });

  ipcMain.handle('connector:test-provider', async (event, ...args: unknown[]): Promise<ProviderTestResult> => {
    validateIpc(event, ctx, args, 1);
    const providerId = typeof args[0] === 'string' ? args[0] : '';
    const target = ctx.core.registry.get(providerId);
    if (!target) return { ok: false, error: 'Provider not found.' };
    ctx.providerHealth.set(target.id, { status: 'checking' });
    await pushSnapshot();
    try {
      const key = (await ctx.core.keys.read(target.id, target.name)) ?? '';
      const result = await testProviderConnection(target, key, new AbortController().signal);
      await ctx.core.catalog.saveProvider(target.id, result.models, result.checkedAt);
      ctx.providerHealth.set(target.id, { status: 'ready', checkedAt: result.checkedAt });
      const snapshot = await pushSnapshot();
      return { ok: true, status: snapshot.providerConnections[target.id], snapshot };
    } catch (error) {
      const message = error instanceof Error ? error.message : `Could not connect to ${target.name}.`;
      ctx.providerHealth.set(target.id, { status: 'error', checkedAt: Date.now(), error: message });
      const snapshot = await pushSnapshot();
      return { ok: false, error: message, snapshot };
    }
  });

  ipcMain.handle('connector:check-provider-limits', async (event, ...args: unknown[]): Promise<ProviderLimitsResult> => {
    validateIpc(event, ctx, args, 1);
    const providerId = typeof args[0] === 'string' ? args[0] : '';
    const target = ctx.core.registry.get(providerId);
    if (!target) {
      return { ok: false, supported: false, providerId, providerName: providerId || 'Provider', error: 'Provider not found.' };
    }
    return queryProviderLimits(target, () => ctx.core.keys.for(target.id, target.name).read());
  });

  ipcMain.handle('connector:update-curation', async (event, ...args: unknown[]) => {
    validateIpc(event, ctx, args, 1);
    if (!isRecord(args[0])) throw new ChatError('Invalid curation configuration.');
    await ctx.core.settings.updateCuration(args[0] as Partial<ModelCurationConfig>);
    return pushSnapshot();
  });

  ipcMain.handle('connector:probe-model', async (event, ...args: unknown[]): Promise<ModelProbeResponse> => {
    validateIpc(event, ctx, args, 1);
    const modelId = typeof args[0] === 'string' ? args[0] : '';
    const result = await ctx.core.probeModel(modelId);
    const snapshot = await pushSnapshot();
    return { ok: result.ok, modelId, result, snapshot };
  });

  ipcMain.handle('connector:upsert-alias', async (event, ...args: unknown[]) => {
    validateIpc(event, ctx, args, 3);
    const alias = typeof args[0] === 'string' ? args[0] : '';
    const targetModelId = typeof args[1] === 'string' ? args[1] : '';
    const description = typeof args[2] === 'string' ? args[2] : undefined;
    await ctx.core.aliases.upsert(alias, targetModelId, description);
    return pushSnapshot();
  });

  ipcMain.handle('connector:remove-alias', async (event, ...args: unknown[]) => {
    validateIpc(event, ctx, args, 1);
    if (typeof args[0] !== 'string') throw new ChatError('Invalid alias.');
    await ctx.core.aliases.remove(args[0]);
    return pushSnapshot();
  });

  ipcMain.handle('connector:create-client', async (event, ...args: unknown[]) => {
    validateIpc(event, ctx, args, 1);
    if (typeof args[0] !== 'string') throw new ChatError('Invalid client name.');
    await ctx.core.clients.create(args[0]);
    return pushSnapshot();
  });

  ipcMain.handle('connector:toggle-client', async (event, ...args: unknown[]) => {
    validateIpc(event, ctx, args, 2);
    if (typeof args[0] !== 'string') throw new ChatError('Invalid client ID.');
    await ctx.core.clients.toggle(args[0], Boolean(args[1]));
    return pushSnapshot();
  });

  ipcMain.handle('connector:rotate-client-token', async (event, ...args: unknown[]) => {
    validateIpc(event, ctx, args, 1);
    if (typeof args[0] !== 'string') throw new ChatError('Invalid client ID.');
    await ctx.core.clients.rotateToken(args[0]);
    return pushSnapshot();
  });

  ipcMain.handle('connector:remove-client', async (event, ...args: unknown[]) => {
    validateIpc(event, ctx, args, 1);
    if (typeof args[0] !== 'string') throw new ChatError('Invalid client ID.');
    await ctx.core.clients.remove(args[0]);
    return pushSnapshot();
  });

  ipcMain.handle('connector:abort-connection', (event, ...args: unknown[]) => {
    validateIpc(event, ctx, args, 1);
    return typeof args[0] === 'string' ? ctx.core.monitor.abort(args[0]) : false;
  });

  ipcMain.handle('connector:clear-recent-connections', async (event, ...args: unknown[]) => {
    validateIpc(event, ctx, args, 0);
    ctx.core.monitor.clearRecent();
    return pushSnapshot();
  });

  ipcMain.handle('connector:reset-usage', async (event, ...args: unknown[]) => {
    validateIpc(event, ctx, args, 0);
    await ctx.core.usage.reset();
    return pushSnapshot();
  });

  ipcMain.handle('connector:send-test-chat', (event, ...args: unknown[]) => {
    validateIpc(event, ctx, args, 1);
    if (!isRecord(args[0])) return { ok: false, error: 'Invalid Test Chat request.' };
    const req = args[0] as unknown as TestChatRequest;
    void ctx.testChat.send(req, (chatEvent) => ctx.sendToRenderer('connector:test-chat-event', chatEvent));
    return { ok: true };
  });

  ipcMain.handle('connector:stop-test-chat', (event, ...args: unknown[]) => {
    validateIpc(event, ctx, args, 1);
    return typeof args[0] === 'string' ? ctx.testChat.stop(args[0]) : false;
  });
}
