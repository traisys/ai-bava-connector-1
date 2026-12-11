export const providerIds = ['nvidia', 'openrouter'] as const;
export type BuiltinProviderId = (typeof providerIds)[number];
export type ProviderId = string;
export type AiModel = string;

export type ProviderKind = 'cloud' | 'local' | 'lan';

export interface ProviderConfig {
  id: ProviderId;
  name: string;
  baseUrl?: string;
  endpoint: string;
  modelsEndpoint: string;
  embeddingsEndpoint?: string;
  authCheckEndpoint?: string;
  headers?: Record<string, string>;
  builtin?: boolean;
  presetId?: string;
  kind?: ProviderKind;
  apiKeyOptional?: boolean;
  enabled?: boolean;
}

export interface ProviderPreset {
  id: string;
  name: string;
  baseUrl: string;
  placeholder: string;
  kind: ProviderKind;
  apiKeyOptional?: boolean;
}

export interface ModelProbeResult {
  checkedAt: number;
  ok: boolean;
  ttftMs?: number;
  totalMs?: number;
  tokensPerSec?: number;
  streamingVerified?: boolean;
  toolsVerified?: boolean;
  error?: string;
}

export interface ModelSpec {
  id: string;
  apiModel: string;
  provider: ProviderId;
  label: string;
  tools: boolean;
  vision: boolean;
  free?: boolean;
  contextLength?: number;
  maxOutputTokens?: number;
  outputTokenParameter?: 'max_tokens' | 'max_completion_tokens';
  extraBody?: Record<string, unknown>;
  probe?: ModelProbeResult;
}

export interface ProviderKeyStatus {
  saved: boolean;
  availability: 'available' | 'unavailable' | 'unreadable';
}

export type ProviderHealthState = 'idle' | 'checking' | 'ready' | 'error';

export interface ProviderHealth {
  status: ProviderHealthState;
  checkedAt?: number;
  error?: string;
}

export interface ProviderConnectionStatus {
  checkedAt: number;
  total: number;
  freeCount: number;
  toolCount: number;
}

export interface ProviderSummary {
  id: ProviderId;
  name: string;
  baseUrl: string;
  builtin: boolean;
  presetId?: string;
  kind: ProviderKind;
  apiKeyOptional: boolean;
  enabled: boolean;
  headers?: Record<string, string>;
}

export interface ProviderModelEntry {
  id: string;
  apiModel: string;
  provider: ProviderId;
  label: string;
  free: boolean;
  tools: boolean;
  vision: boolean;
  contextLength?: number;
  maxOutputTokens?: number;
  probe?: ModelProbeResult;
}

export interface ProviderLimitsDetail {
  label: string;
  value: string;
}

export interface ProviderLimitsResult {
  ok: boolean;
  supported: boolean;
  providerId: ProviderId;
  providerName: string;
  checkedAt?: number;
  summary?: string;
  details?: ProviderLimitsDetail[];
  error?: string;
}

export interface AddProviderInput {
  presetId?: string;
  name: string;
  baseUrl?: string;
  headers?: Record<string, string>;
  kind?: ProviderKind;
  apiKeyOptional?: boolean;
}

export interface UpdateProviderInput {
  id: ProviderId;
  name?: string;
  baseUrl?: string;
  headers?: Record<string, string>;
  apiKeyOptional?: boolean;
  enabled?: boolean;
}
