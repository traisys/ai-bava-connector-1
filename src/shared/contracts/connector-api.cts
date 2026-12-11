import type {
  AddProviderInput,
  ModelProbeResult,
  ProviderConnectionStatus,
  ProviderHealth,
  ProviderId,
  ProviderKeyStatus,
  ProviderLimitsResult,
  ProviderModelEntry,
  ProviderPreset,
  ProviderSummary,
  UpdateProviderInput,
} from '../types/provider.cjs';
import type {
  ApiServerConfig,
  ApiServerStatus,
  ClientProfile,
  ConnectionMonitorEvent,
  ConnectorSettings,
  LiveConnectionRecord,
  ModelAlias,
  ModelCurationConfig,
  ResourceUsageSnapshot,
  TestChatEvent,
  TestChatRequest,
  ThemeSource,
} from '../types/connector.cjs';

export interface ConnectorSnapshot {
  version: string;
  settings: ConnectorSettings;
  apiStatus: ApiServerStatus;
  providers: ProviderSummary[];
  providerPresets: readonly ProviderPreset[];
  providerKeys: Record<string, ProviderKeyStatus>;
  providerHealth: Record<string, ProviderHealth>;
  providerConnections: Record<string, ProviderConnectionStatus | null>;
  models: ProviderModelEntry[];
  exposedModelIds: string[];
  aliases: ModelAlias[];
  clients: ClientProfile[];
  activeConnections: LiveConnectionRecord[];
  recentConnections: LiveConnectionRecord[];
  usage: ResourceUsageSnapshot;
}

export interface ProviderTestResult {
  ok: boolean;
  status?: ProviderConnectionStatus | null;
  error?: string;
  snapshot?: ConnectorSnapshot;
}

export interface ProviderMutationResult {
  ok: boolean;
  provider?: ProviderSummary;
  error?: string;
  snapshot?: ConnectorSnapshot;
}

export interface ProviderKeyResult {
  ok: boolean;
  status?: ProviderKeyStatus;
  error?: string;
  snapshot?: ConnectorSnapshot;
}

export interface ModelProbeResponse {
  ok: boolean;
  modelId: string;
  result: ModelProbeResult;
  snapshot?: ConnectorSnapshot;
}

export interface ConnectorApi {
  getSnapshot(): Promise<ConnectorSnapshot>;
  // Server lifecycle
  startApiServer(): Promise<ConnectorSnapshot>;
  stopApiServer(): Promise<ConnectorSnapshot>;
  updateApiConfig(config: Partial<ApiServerConfig>): Promise<ConnectorSnapshot>;
  // Settings & theme
  setTheme(theme: ThemeSource): Promise<ConnectorSnapshot>;
  setMinimizeToTray(enabled: boolean): Promise<ConnectorSnapshot>;
  setDefaultTestModel(modelId: string): Promise<ConnectorSnapshot>;
  // Providers & keys
  addProvider(input: AddProviderInput): Promise<ProviderMutationResult>;
  updateProvider(input: UpdateProviderInput): Promise<ProviderMutationResult>;
  removeProvider(providerId: ProviderId): Promise<ProviderMutationResult>;
  setProviderKey(providerId: ProviderId, apiKey: string): Promise<ProviderKeyResult>;
  removeProviderKey(providerId: ProviderId): Promise<ProviderKeyResult>;
  testProvider(providerId: ProviderId): Promise<ProviderTestResult>;
  checkProviderLimits(providerId: ProviderId): Promise<ProviderLimitsResult>;
  // Models, curation, Paid Lock, Probe, Aliases
  updateCuration(patch: Partial<ModelCurationConfig>): Promise<ConnectorSnapshot>;
  probeModel(modelId: string): Promise<ModelProbeResponse>;
  upsertAlias(alias: string, targetModelId: string, description?: string): Promise<ConnectorSnapshot>;
  removeAlias(alias: string): Promise<ConnectorSnapshot>;
  // Client profiles
  createClientProfile(name: string): Promise<ConnectorSnapshot>;
  toggleClientProfile(id: string, enabled: boolean): Promise<ConnectorSnapshot>;
  rotateClientToken(id: string): Promise<ConnectorSnapshot>;
  removeClientProfile(id: string): Promise<ConnectorSnapshot>;
  // Live Connections Monitor & Resource Usage
  abortConnection(connectionId: string): Promise<boolean>;
  clearRecentConnections(): Promise<ConnectorSnapshot>;
  resetUsage(): Promise<ConnectorSnapshot>;
  // Test Chat
  sendTestChat(request: TestChatRequest): Promise<{ ok: boolean; error?: string }>;
  stopTestChat(requestId: string): Promise<boolean>;
  // Live event subscriptions
  onConnectionEvent(listener: (event: ConnectionMonitorEvent) => void): () => void;
  onTestChatEvent(listener: (event: TestChatEvent) => void): () => void;
  onStateChanged(listener: (snapshot: ConnectorSnapshot) => void): () => void;
}
