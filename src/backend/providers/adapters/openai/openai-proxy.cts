import { setTimeout as delay } from 'node:timers/promises';
import type { ModelSpec, ProviderConfig } from '../../../../shared/types/provider.cjs';
import type { ConnectionTokenUsage } from '../../../../shared/types/connector.cjs';
import { ChatError, isRecord } from '../../../../shared/utils/errors.cjs';
import { normalizeApiKey, outputTokenParameter } from '../../catalog/provider-catalog.cjs';
import {
  httpError,
  maxRateLimitRetries,
  maxRetryWaitMs,
  maxTransientRetries,
  providerErrorFields,
  retryableStatuses,
  retryDelay,
} from '../../contract/provider-errors.cjs';

function supportsStreamUsage(provider: ProviderConfig): boolean {
  const family = provider.presetId ?? provider.id;
  return family === 'openai' || family === 'openrouter' || family === 'gemini';
}

export function extractUsageFromPayload(raw: unknown): ConnectionTokenUsage | undefined {
  if (!isRecord(raw)) return undefined;
  const inputTokens = typeof raw.prompt_tokens === 'number' && Number.isFinite(raw.prompt_tokens) ? raw.prompt_tokens
    : typeof raw.input_tokens === 'number' && Number.isFinite(raw.input_tokens) ? raw.input_tokens : undefined;
  const outputTokens = typeof raw.completion_tokens === 'number' && Number.isFinite(raw.completion_tokens) ? raw.completion_tokens
    : typeof raw.output_tokens === 'number' && Number.isFinite(raw.output_tokens) ? raw.output_tokens : undefined;
  const totalTokens = typeof raw.total_tokens === 'number' && Number.isFinite(raw.total_tokens) ? raw.total_tokens
    : inputTokens !== undefined && outputTokens !== undefined ? inputTokens + outputTokens : undefined;
  const details = isRecord(raw.prompt_tokens_details) ? raw.prompt_tokens_details : undefined;
  const cachedTokens = details && typeof details.cached_tokens === 'number' && Number.isFinite(details.cached_tokens)
    ? details.cached_tokens
    : typeof raw.cached_tokens === 'number' && Number.isFinite(raw.cached_tokens) ? raw.cached_tokens : undefined;
  const costUsd = typeof raw.cost === 'number' && Number.isFinite(raw.cost) ? raw.cost : undefined;
  if (inputTokens === undefined && outputTokens === undefined && totalTokens === undefined && cachedTokens === undefined && costUsd === undefined) {
    return undefined;
  }
  return { inputTokens, outputTokens, totalTokens, cachedTokens, costUsd };
}

export interface ProxyHooks {
  signal: AbortSignal;
  onRetry?: (attempt: number, statusCode?: number, waitMs?: number) => void;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  retryBackoff?: { transientBaseMs?: number; rateLimitBaseMs?: number };
}

async function fetchWithRetry(
  url: string,
  provider: ProviderConfig,
  apiKey: string,
  body: Record<string, unknown>,
  accept: string,
  hooks: ProxyHooks,
): Promise<{ response: Response; retries: number }> {
  const trimmedKey = apiKey.trim();
  const key = trimmedKey ? normalizeApiKey(trimmedKey, provider.name) : '';
  if (!key && !provider.apiKeyOptional) {
    throw new ChatError(`API key is not configured for ${provider.name}.`, 'provider_auth');
  }
  const fetchImpl = hooks.fetchImpl ?? fetch;
  const timeoutMs = hooks.timeoutMs ?? 300_000;
  const timeout = AbortSignal.timeout(timeoutMs);
  const requestSignal = AbortSignal.any([hooks.signal, timeout]);
  const transientBaseMs = hooks.retryBackoff?.transientBaseMs ?? 500;
  const rateLimitBaseMs = hooks.retryBackoff?.rateLimitBaseMs ?? 2_000;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: accept,
    ...provider.headers,
    ...(key ? { Authorization: `Bearer ${key}` } : {}),
  };

  let retries = 0;
  for (let attempt = 0; ; attempt++) {
    requestSignal.throwIfAborted();
    let response: Response;
    try {
      response = await fetchImpl(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        redirect: 'error',
        signal: requestSignal,
      });
    } catch (error) {
      if (hooks.signal.aborted) hooks.signal.throwIfAborted();
      if (timeout.aborted) throw new ChatError(`${provider.name} request timed out.`, 'provider_timeout');
      if (attempt >= maxTransientRetries) {
        throw new ChatError(`Could not reach ${provider.name}. Check your network connection.`, 'provider_network');
      }
      retries++;
      const wait = retryDelay(null, attempt, undefined, transientBaseMs, rateLimitBaseMs);
      hooks.onRetry?.(retries, undefined, wait);
      await delay(wait, undefined, { signal: requestSignal });
      continue;
    }

    if (response.ok) return { response, retries };

    const inspectBody = [400, 402, 403, 413, 422, 429].includes(response.status);
    const info = inspectBody ? await providerErrorFields(response) : { fields: [] };
    if (!inspectBody) void response.body?.cancel().catch(() => undefined);
    requestSignal.throwIfAborted();
    const failure = httpError(provider.name, response.status, info, key);
    const maxAttempt = response.status === 429 ? maxRateLimitRetries : maxTransientRetries;
    const wait = retryDelay(response.headers, attempt, response.status, transientBaseMs, rateLimitBaseMs);
    if (attempt >= maxAttempt || !retryableStatuses.has(response.status) ||
        failure.code === 'provider_quota' || wait > maxRetryWaitMs) {
      throw Object.assign(failure, { statusCode: response.status });
    }
    retries++;
    hooks.onRetry?.(retries, response.status, wait);
    await delay(wait, undefined, { signal: requestSignal });
  }
}

export function buildUpstreamChatBody(
  requestBody: Record<string, unknown>,
  spec: ModelSpec,
  provider: ProviderConfig,
): Record<string, unknown> {
  const stream = requestBody.stream === true;
  const body: Record<string, unknown> = {
    ...spec.extraBody,
    ...requestBody,
    model: spec.apiModel,
    stream,
  };

  // Map max_tokens <-> max_completion_tokens when provider requires it.
  const tokenParam = outputTokenParameter(spec, provider);
  if (tokenParam === 'max_completion_tokens' && body.max_tokens !== undefined && body.max_completion_tokens === undefined) {
    body.max_completion_tokens = body.max_tokens;
    delete body.max_tokens;
  }

  if (stream && supportsStreamUsage(provider) && body.stream_options === undefined) {
    body.stream_options = { include_usage: true };
  }
  return body;
}

export async function proxyChatCompletions(
  provider: ProviderConfig,
  spec: ModelSpec,
  apiKey: string,
  requestBody: Record<string, unknown>,
  hooks: ProxyHooks,
): Promise<{ response: Response; retries: number }> {
  const upstreamBody = buildUpstreamChatBody(requestBody, spec, provider);
  const accept = upstreamBody.stream === true ? 'text/event-stream' : 'application/json';
  return fetchWithRetry(provider.endpoint, provider, apiKey, upstreamBody, accept, hooks);
}

export async function proxyEmbeddings(
  provider: ProviderConfig,
  spec: ModelSpec,
  apiKey: string,
  requestBody: Record<string, unknown>,
  hooks: ProxyHooks,
): Promise<{ response: Response; retries: number }> {
  const url = provider.embeddingsEndpoint ?? `${(provider.baseUrl ?? provider.endpoint.replace(/\/chat\/completions$/, ''))}/embeddings`;
  const upstreamBody: Record<string, unknown> = {
    ...requestBody,
    model: spec.apiModel,
  };
  return fetchWithRetry(url, provider, apiKey, upstreamBody, 'application/json', hooks);
}
