import { contextBridge, ipcRenderer } from 'electron';
import type { ConnectorApi } from '../../../shared/contracts/connector-api.cjs';
import type { ConnectionMonitorEvent, TestChatEvent } from '../../../shared/types/connector.cjs';

function subscribe<T>(channel: string, listener: (payload: T) => void): () => void {
  const wrapped = (_event: Electron.IpcRendererEvent, payload: T) => listener(payload);
  ipcRenderer.on(channel, wrapped);
  return () => ipcRenderer.removeListener(channel, wrapped);
}

const api: ConnectorApi = {
  getSnapshot: () => ipcRenderer.invoke('connector:get-snapshot'),
  startApiServer: () => ipcRenderer.invoke('connector:start-api'),
  stopApiServer: () => ipcRenderer.invoke('connector:stop-api'),
  updateApiConfig: (config) => ipcRenderer.invoke('connector:update-api-config', config),
  setTheme: (theme) => ipcRenderer.invoke('connector:set-theme', theme),
  setMinimizeToTray: (enabled) => ipcRenderer.invoke('connector:set-minimize-to-tray', enabled),
  setDefaultTestModel: (modelId) => ipcRenderer.invoke('connector:set-default-test-model', modelId),
  addProvider: (input) => ipcRenderer.invoke('connector:add-provider', input),
  updateProvider: (input) => ipcRenderer.invoke('connector:update-provider', input),
  removeProvider: (providerId) => ipcRenderer.invoke('connector:remove-provider', providerId),
  setProviderKey: (providerId, apiKey) => ipcRenderer.invoke('connector:set-provider-key', providerId, apiKey),
  removeProviderKey: (providerId) => ipcRenderer.invoke('connector:remove-provider-key', providerId),
  testProvider: (providerId) => ipcRenderer.invoke('connector:test-provider', providerId),
  checkProviderLimits: (providerId) => ipcRenderer.invoke('connector:check-provider-limits', providerId),
  updateCuration: (patch) => ipcRenderer.invoke('connector:update-curation', patch),
  probeModel: (modelId) => ipcRenderer.invoke('connector:probe-model', modelId),
  upsertAlias: (alias, targetModelId, description) => ipcRenderer.invoke('connector:upsert-alias', alias, targetModelId, description),
  removeAlias: (alias) => ipcRenderer.invoke('connector:remove-alias', alias),
  createClientProfile: (name) => ipcRenderer.invoke('connector:create-client', name),
  toggleClientProfile: (id, enabled) => ipcRenderer.invoke('connector:toggle-client', id, enabled),
  rotateClientToken: (id) => ipcRenderer.invoke('connector:rotate-client-token', id),
  removeClientProfile: (id) => ipcRenderer.invoke('connector:remove-client', id),
  abortConnection: (connectionId) => ipcRenderer.invoke('connector:abort-connection', connectionId),
  clearRecentConnections: () => ipcRenderer.invoke('connector:clear-recent-connections'),
  resetUsage: () => ipcRenderer.invoke('connector:reset-usage'),
  sendTestChat: (request) => ipcRenderer.invoke('connector:send-test-chat', request),
  stopTestChat: (requestId) => ipcRenderer.invoke('connector:stop-test-chat', requestId),
  onConnectionEvent: (listener) => subscribe<ConnectionMonitorEvent>('connector:connection-event', listener),
  onTestChatEvent: (listener) => subscribe<TestChatEvent>('connector:test-chat-event', listener),
  onStateChanged: (listener) => subscribe('connector:state-changed', listener),
};

contextBridge.exposeInMainWorld('connector', api);
