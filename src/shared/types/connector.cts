import type { ProviderId } from './provider.cjs';

export type ThemeSource = 'dark' | 'light' | 'system';

export type ModelExposureMode = 'all' | 'free-only' | 'selected';

export interface ModelCurationConfig {
  exposureMode: ModelExposureMode;
  exposedModels: string[];
  paidLock: boolean;
}

export interface ModelAlias {
  alias: string; // e.g. "bava/coder"
  targetModelId: string; // e.g. "openrouter:qwen/qwen3-coder:free"
  description?: string;
  updatedAt: number;
}

export interface ClientProfile {
  id: string;
  name: string;
  token: string;
  enabled: boolean;
  createdAt: number;
  lastUsedAt?: number;
}

export interface ClientProfilePublic {
  id: string;
  name: string;
  tokenPrefix: string;
  token?: string;
  enabled: boolean;
  createdAt: number;
  lastUsedAt?: number;
}

export interface ApiServerConfig {
  host: string;
  port: number;
  autoStart: boolean;
  requireAuth: boolean;
}

export interface ConnectorSettings {
  theme: ThemeSource;
  minimizeToTray: boolean;
  api: ApiServerConfig;
  curation: ModelCurationConfig;
  defaultTestModel?: string;
}

export interface ApiServerStatus {
  running: boolean;
  host: string;
  port: number;
  baseUrl: string;
  startedAt?: number;
  error?: string;
}

export type ConnectionPhase = 'connecting' | 'streaming' | 'retrying' | 'completed' | 'error' | 'aborted';

export interface ConnectionTokenUsage {
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  cachedTokens?: number;
  costUsd?: number;
}

export interface LiveConnectionRecord {
  id: string;
  source: 'api' | 'test-chat' | 'probe';
  clientId?: string;
  clientName: string;
  method: string;
  endpoint: string;
  requestedModel: string;
  resolvedModel: string;
  providerId: ProviderId;
  providerName: string;
  stream: boolean;
  phase: ConnectionPhase;
  statusCode?: number;
  startedAt: number;
  finishedAt?: number;
  ttftMs?: number;
  durationMs?: number;
  retries: number;
  usage?: ConnectionTokenUsage;
  error?: string;
}

export interface UsageBucket {
  requests: number;
  succeeded: number;
  errors: number;
  aborted: number;
  retries: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  cachedTokens: number;
  costUsd: number;
  lastUsedAt?: number;
}

export interface ResourceUsageSnapshot {
  updatedAt: number;
  total: UsageBucket;
  byProvider: Record<string, UsageBucket>;
  byModel: Record<string, UsageBucket>;
  byClient: Record<string, UsageBucket>;
}

export interface TestChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface TestChatRequest {
  requestId: string;
  model: string;
  messages: TestChatMessage[];
  temperature?: number;
  maxTokens?: number;
}

export interface TestChatEvent {
  requestId: string;
  connectionId?: string;
  type: 'start' | 'delta' | 'usage' | 'done' | 'error' | 'aborted';
  delta?: string;
  usage?: ConnectionTokenUsage;
  ttftMs?: number;
  durationMs?: number;
  error?: string;
}

export interface ConnectionMonitorEvent {
  type: 'upsert' | 'clear';
  connection?: LiveConnectionRecord;
}
