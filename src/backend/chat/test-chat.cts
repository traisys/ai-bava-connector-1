import type { ConnectionTokenUsage, TestChatEvent, TestChatRequest } from '../../shared/types/connector.cjs';
import { isRecord } from '../../shared/utils/errors.cjs';
import { readEvents } from '../providers/adapters/openai/sse-reader.cjs';
import { readStreamFrame } from '../providers/adapters/openai/stream-chunks.cjs';
import type { ConnectorCore } from '../connector/connector-core.cjs';

export class TestChatService {
  private readonly activeRequests = new Map<string, AbortController>();

  constructor(private readonly core: ConnectorCore) {}

  stop(requestId: string): boolean {
    const controller = this.activeRequests.get(requestId);
    if (!controller) return false;
    controller.abort(new Error('Test Chat generation stopped by user.'));
    this.activeRequests.delete(requestId);
    return true;
  }

  stopAll(): void {
    for (const controller of this.activeRequests.values()) {
      controller.abort(new Error('Test Chat shutting down.'));
    }
    this.activeRequests.clear();
  }

  async send(request: TestChatRequest, emit: (event: TestChatEvent) => void): Promise<void> {
    const controller = new AbortController();
    this.activeRequests.set(request.requestId, controller);
    const startedAt = performance.now();
    let ttftMs: number | undefined;
    let lastUsage: ConnectionTokenUsage | undefined;

    try {
      const call = await this.core.openChatCompletion(
        {
          model: request.model,
          messages: request.messages,
          stream: true,
          ...(request.temperature !== undefined ? { temperature: request.temperature } : {}),
          ...(request.maxTokens !== undefined ? { max_tokens: request.maxTokens } : {}),
        },
        {
          source: 'test-chat',
          clientName: 'Test Chat',
          endpoint: '/v1/chat/completions',
          signal: controller.signal,
        },
      );

      emit({ requestId: request.requestId, connectionId: call.connectionId, type: 'start' });

      if (!call.response.body) {
        call.finish('error', undefined, 502, 'Provider returned an empty stream.');
        emit({ requestId: request.requestId, connectionId: call.connectionId, type: 'error', error: 'Provider returned an empty stream.' });
        return;
      }

      try {
        for await (const rawEvent of readEvents(call.response.body, call.target.provider.name)) {
          if (rawEvent === '[DONE]') break;
          const { choice, usage } = readStreamFrame(rawEvent, call.target.provider.name);
          if (usage) {
            lastUsage = usage;
            emit({ requestId: request.requestId, connectionId: call.connectionId, type: 'usage', usage });
          }
          if (choice && isRecord(choice.delta) && typeof choice.delta.content === 'string' && choice.delta.content.length > 0) {
            if (ttftMs === undefined) {
              ttftMs = Math.max(1, Math.round(performance.now() - startedAt));
              call.markFirstToken();
            }
            emit({ requestId: request.requestId, connectionId: call.connectionId, type: 'delta', delta: choice.delta.content });
          }
        }
        const durationMs = Math.max(1, Math.round(performance.now() - startedAt));
        call.finish(call.signal.aborted ? 'aborted' : 'completed', lastUsage, 200);
        emit({
          requestId: request.requestId,
          connectionId: call.connectionId,
          type: call.signal.aborted ? 'aborted' : 'done',
          ttftMs,
          durationMs,
          usage: lastUsage,
        });
      } catch (streamError) {
        const aborted = controller.signal.aborted || call.signal.aborted;
        const message = streamError instanceof Error ? streamError.message : 'Stream interrupted.';
        call.finish(aborted ? 'aborted' : 'error', lastUsage, aborted ? 499 : 502, message);
        emit({
          requestId: request.requestId,
          connectionId: call.connectionId,
          type: aborted ? 'aborted' : 'error',
          error: aborted ? undefined : message,
          durationMs: Math.max(1, Math.round(performance.now() - startedAt)),
        });
      }
    } catch (error) {
      const aborted = controller.signal.aborted;
      emit({
        requestId: request.requestId,
        type: aborted ? 'aborted' : 'error',
        error: aborted ? undefined : (error instanceof Error ? error.message : 'Test Chat request failed.'),
      });
    } finally {
      this.activeRequests.delete(request.requestId);
    }
  }
}
