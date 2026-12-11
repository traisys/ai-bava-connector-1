import type { ModelProbeResult, ModelSpec, ProviderConfig } from '../../../shared/types/provider.cjs';
import { ChatError, isRecord } from '../../../shared/utils/errors.cjs';
import { extractUsageFromPayload, proxyChatCompletions } from '../adapters/openai/openai-proxy.cjs';
import { readEvents } from '../adapters/openai/sse-reader.cjs';
import { readStreamFrame } from '../adapters/openai/stream-chunks.cjs';

const probeToolDefinition = {
  type: 'function',
  function: {
    name: 'ping_check',
    description: 'Verification ping tool for capability probing.',
    parameters: {
      type: 'object',
      properties: { ok: { type: 'boolean' } },
      required: ['ok'],
    },
  },
};

export async function probeProviderModel(
  provider: ProviderConfig,
  spec: ModelSpec,
  apiKey: string,
  signal: AbortSignal,
  fetchImpl: typeof fetch = fetch,
): Promise<ModelProbeResult> {
  const startedAt = performance.now();
  const checkedAt = Date.now();
  try {
    const { response } = await proxyChatCompletions(
      provider,
      spec,
      apiKey,
      {
        messages: [{ role: 'user', content: 'Reply with OK.' }],
        stream: true,
        max_tokens: 16,
        temperature: 0,
      },
      { signal, fetchImpl, timeoutMs: 25_000, retryBackoff: { transientBaseMs: 250, rateLimitBaseMs: 1_000 } },
    );

    let ttftMs: number | undefined;
    let outputChars = 0;
    let outputTokens: number | undefined;
    let streamingVerified = false;
    const contentType = response.headers.get('content-type') ?? '';

    if (response.body && /^text\/event-stream(?:\s*;|$)/i.test(contentType)) {
      streamingVerified = true;
      for await (const event of readEvents(response.body, provider.name)) {
        if (event === '[DONE]') break;
        const { choice, usage } = readStreamFrame(event, provider.name);
        if (usage?.outputTokens !== undefined) outputTokens = usage.outputTokens;
        if (choice && isRecord(choice.delta) && typeof choice.delta.content === 'string' && choice.delta.content.length > 0) {
          if (ttftMs === undefined) ttftMs = Math.max(1, Math.round(performance.now() - startedAt));
          outputChars += choice.delta.content.length;
        }
      }
    } else {
      const payload: unknown = await response.json().catch(() => undefined);
      ttftMs = Math.max(1, Math.round(performance.now() - startedAt));
      if (isRecord(payload)) {
        const usage = extractUsageFromPayload(payload.usage);
        if (usage?.outputTokens !== undefined) outputTokens = usage.outputTokens;
      }
    }

    const totalMs = Math.max(1, Math.round(performance.now() - startedAt));
    const estimatedTokens = outputTokens ?? Math.max(1, Math.ceil(outputChars / 4));
    const genSeconds = Math.max(0.05, ((totalMs - (ttftMs ?? 0)) || totalMs) / 1000);
    const tokensPerSec = Number((estimatedTokens / genSeconds).toFixed(1));

    // Lightweight tool-calling compatibility check (single non-streaming request).
    let toolsVerified: boolean | undefined;
    if (spec.tools) {
      try {
        const toolProbe = await proxyChatCompletions(
          provider,
          spec,
          apiKey,
          {
            messages: [{ role: 'user', content: 'Call ping_check with ok=true.' }],
            tools: [probeToolDefinition],
            tool_choice: 'auto',
            stream: false,
            max_tokens: 32,
            temperature: 0,
          },
          { signal, fetchImpl, timeoutMs: 20_000, retryBackoff: { transientBaseMs: 250, rateLimitBaseMs: 1_000 } },
        );
        const toolJson: unknown = await toolProbe.response.json().catch(() => undefined);
        const choices = isRecord(toolJson) && Array.isArray(toolJson.choices) ? toolJson.choices : [];
        const first = choices[0];
        const msg = isRecord(first) && isRecord(first.message) ? first.message : undefined;
        toolsVerified = Boolean(msg && (Array.isArray(msg.tool_calls) || typeof msg.content === 'string'));
      } catch (toolError) {
        if (toolError instanceof ChatError && toolError.code === 'provider_incompatible_model') {
          toolsVerified = false;
        }
      }
    }

    return {
      checkedAt,
      ok: true,
      ttftMs: ttftMs ?? totalMs,
      totalMs,
      tokensPerSec,
      streamingVerified,
      ...(toolsVerified !== undefined ? { toolsVerified } : {}),
    };
  } catch (error) {
    return {
      checkedAt,
      ok: false,
      totalMs: Math.max(1, Math.round(performance.now() - startedAt)),
      error: error instanceof Error ? error.message : `Probe failed for ${spec.id}.`,
    };
  }
}
