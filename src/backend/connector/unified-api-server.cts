import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { ApiServerStatus, ConnectionTokenUsage } from '../../shared/types/connector.cjs';
import { ChatError, isRecord } from '../../shared/utils/errors.cjs';
import { extractUsageFromPayload } from '../providers/index.cjs';
import type { ConnectorCore } from './connector-core.cjs';

const maxRequestBodyBytes = 10 * 1024 * 1024; // 10 MiB

function sendJson(res: ServerResponse, statusCode: number, payload: unknown): void {
  if (res.headersSent) return;
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Client-Name',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function errorStatusFor(error: unknown): { status: number; code: string; message: string } {
  if (error instanceof ChatError) {
    const explicit = (error as { statusCode?: number }).statusCode;
    if (explicit && explicit >= 400 && explicit <= 599) {
      return { status: explicit, code: error.code ?? 'upstream_error', message: error.message };
    }
    switch (error.code) {
      case 'paid_model_locked': return { status: 403, code: error.code, message: error.message };
      case 'provider_auth': return { status: 401, code: error.code, message: error.message };
      case 'alias_not_found':
      case 'provider_not_found': return { status: 404, code: error.code, message: error.message };
      case 'provider_disabled': return { status: 503, code: error.code, message: error.message };
      case 'invalid_model':
      case 'provider_invalid_request':
      case 'provider_incompatible_model': return { status: 400, code: error.code, message: error.message };
      case 'provider_rate_limit':
      case 'provider_request_limit': return { status: 429, code: error.code, message: error.message };
      case 'provider_timeout': return { status: 504, code: error.code, message: error.message };
      default: return { status: 502, code: error.code ?? 'connector_error', message: error.message };
    }
  }
  return {
    status: 500,
    code: 'internal_error',
    message: error instanceof Error ? error.message : 'Internal connector error.',
  };
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.byteLength;
    if (total > maxRequestBodyBytes) {
      throw new ChatError('Request payload exceeds the 10 MiB limit.', 'provider_payload_limit');
    }
    chunks.push(buf);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new ChatError('Request body must be valid JSON.', 'provider_invalid_request');
  }
  if (!isRecord(parsed)) {
    throw new ChatError('Request body must be a JSON object.', 'provider_invalid_request');
  }
  return parsed;
}

function sniffSseLine(line: string): { hasDelta: boolean; usage?: ConnectionTokenUsage } {
  const trimmed = line.trim();
  if (!trimmed.startsWith('data:')) return { hasDelta: false };
  const payloadText = trimmed.slice(5).trim();
  if (!payloadText || payloadText === '[DONE]') return { hasDelta: false };
  try {
    const parsed: unknown = JSON.parse(payloadText);
    if (!isRecord(parsed)) return { hasDelta: false };
    const usage = extractUsageFromPayload(parsed.usage);
    const choices = Array.isArray(parsed.choices) ? parsed.choices : [];
    const first = choices[0];
    const delta = isRecord(first) && isRecord(first.delta) ? first.delta : undefined;
    const hasDelta = Boolean(
      delta && (
        (typeof delta.content === 'string' && delta.content.length > 0) ||
        (typeof delta.reasoning_content === 'string' && delta.reasoning_content.length > 0) ||
        Array.isArray(delta.tool_calls)
      ),
    );
    return { hasDelta, usage };
  } catch {
    return { hasDelta: false };
  }
}

export class UnifiedApiServer {
  private server: Server | null = null;
  private startedAt?: number;
  private boundHost = '127.0.0.1';
  private boundPort = 11435;
  private lastError?: string;

  constructor(
    private readonly core: ConnectorCore,
    private readonly version = '0.1.0',
  ) {}

  status(): ApiServerStatus {
    const cfg = this.core.settings.get().api;
    const host = this.server ? this.boundHost : cfg.host;
    const port = this.server ? this.boundPort : cfg.port;
    return {
      running: Boolean(this.server),
      host,
      port,
      baseUrl: `http://${host}:${port}/v1`,
      ...(this.startedAt ? { startedAt: this.startedAt } : {}),
      ...(this.lastError ? { error: this.lastError } : {}),
    };
  }

  async start(): Promise<ApiServerStatus> {
    if (this.server) return this.status();
    const { host, port } = this.core.settings.get().api;
    const server = createServer((req, res) => {
      void this.handleRequest(req, res);
    });
    this.lastError = undefined;
    await new Promise<void>((resolve, reject) => {
      server.once('error', (err) => {
        this.lastError = err.message;
        reject(err);
      });
      server.listen(port, host, () => {
        const addr = server.address() as AddressInfo | null;
        this.server = server;
        this.boundHost = addr?.address ?? host;
        this.boundPort = addr?.port ?? port;
        this.startedAt = Date.now();
        resolve();
      });
    });
    return this.status();
  }

  async stop(): Promise<ApiServerStatus> {
    this.core.monitor.abortAll();
    const current = this.server;
    this.server = null;
    this.startedAt = undefined;
    if (!current) return this.status();
    await new Promise<void>((resolve) => {
      current.close(() => resolve());
    });
    return this.status();
  }

  async restart(): Promise<ApiServerStatus> {
    await this.stop();
    return this.start();
  }

  private resolveClient(req: IncomingMessage): { ok: true; clientId?: string; clientName: string } | { ok: false; message: string } {
    const authHeader = typeof req.headers.authorization === 'string' ? req.headers.authorization : '';
    const bearer = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
    const profile = this.core.clients.authenticate(bearer);
    const { requireAuth } = this.core.settings.get().api;

    if (profile) {
      if (!profile.enabled) {
        return { ok: false, message: `Client profile "${profile.name}" is disabled.` };
      }
      this.core.clients.noteUsed(profile.id);
      return { ok: true, clientId: profile.id, clientName: profile.name };
    }

    if (requireAuth) {
      return { ok: false, message: 'Valid Bearer client token is required by AI Bava Connector.' };
    }

    const customName = typeof req.headers['x-client-name'] === 'string' ? req.headers['x-client-name'].trim() : '';
    const ua = typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'].split(' ')[0] ?? '' : '';
    return { ok: true, clientName: (customName || ua || 'Local Client').slice(0, 48) };
  }

  private async handleRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const method = (req.method ?? 'GET').toUpperCase();
    const pathname = new URL(req.url ?? '/', 'http://127.0.0.1').pathname.replace(/\/+$/, '') || '/';

    if (method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Client-Name',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      });
      res.end();
      return;
    }

    if (method === 'GET' && (pathname === '/health' || pathname === '/v1/status')) {
      sendJson(res, 200, {
        status: 'ok',
        service: 'ai-bava-connector',
        version: this.version,
        uptimeSec: this.startedAt ? Math.floor((Date.now() - this.startedAt) / 1000) : 0,
        providers: this.core.activeProviderIds().length,
        exposedModels: this.core.listExposedModels().length,
        activeConnections: this.core.monitor.activeList().length,
      });
      return;
    }

    const client = this.resolveClient(req);
    if (!client.ok) {
      sendJson(res, 401, { error: { message: client.message, type: 'authentication_error', code: 'invalid_client_token' } });
      return;
    }

    if (method === 'GET' && pathname === '/v1/models') {
      sendJson(res, 200, { object: 'list', data: this.core.listExposedModels() });
      return;
    }

    if (method === 'POST' && pathname === '/v1/chat/completions') {
      await this.handleChatCompletions(req, res, client);
      return;
    }

    if (method === 'POST' && pathname === '/v1/embeddings') {
      await this.handleEmbeddings(req, res, client);
      return;
    }

    sendJson(res, 404, { error: { message: `Unknown endpoint: ${method} ${pathname}`, type: 'invalid_request_error', code: 'not_found' } });
  }

  private async handleChatCompletions(
    req: IncomingMessage,
    res: ServerResponse,
    client: { clientId?: string; clientName: string },
  ): Promise<void> {
    const clientAbort = new AbortController();
    const onClose = () => {
      if (!res.writableEnded) clientAbort.abort(new Error('Client disconnected.'));
    };
    res.on('close', onClose);

    try {
      const body = await readJsonBody(req);
      if (!Array.isArray(body.messages) || body.messages.length === 0) {
        throw new ChatError('Field "messages" must be a non-empty array.', 'provider_invalid_request');
      }

      const stream = body.stream === true;
      const call = await this.core.openChatCompletion(body, {
        source: 'api',
        clientId: client.clientId,
        clientName: client.clientName,
        endpoint: '/v1/chat/completions',
        signal: clientAbort.signal,
      });

      if (!stream) {
        const text = await call.response.text();
        let usage: ConnectionTokenUsage | undefined;
        try {
          const parsed: unknown = JSON.parse(text);
          if (isRecord(parsed)) usage = extractUsageFromPayload(parsed.usage);
        } catch {
          // Pass through raw response text as-is.
        }
        call.finish('completed', usage, call.response.status);
        res.writeHead(call.response.status, {
          'Content-Type': call.response.headers.get('content-type') ?? 'application/json; charset=utf-8',
          'Access-Control-Allow-Origin': '*',
          'Cache-Control': 'no-store',
        });
        res.end(text);
        return;
      }

      if (!call.response.body) {
        call.finish('error', undefined, 502, 'Upstream returned an empty stream.');
        sendJson(res, 502, { error: { message: 'Upstream returned an empty stream.', type: 'upstream_error', code: 'empty_stream' } });
        return;
      }

      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'Access-Control-Allow-Origin': '*',
      });

      const reader = call.response.body.getReader();
      const decoder = new TextDecoder();
      let lineBuffer = '';
      let lastUsage: ConnectionTokenUsage | undefined;
      let sawFirstToken = false;

      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (!res.writableEnded) res.write(value);
          lineBuffer += decoder.decode(value, { stream: true });
          let nl = lineBuffer.indexOf('\n');
          while (nl !== -1) {
            const line = lineBuffer.slice(0, nl);
            lineBuffer = lineBuffer.slice(nl + 1);
            const info = sniffSseLine(line);
            if (info.hasDelta && !sawFirstToken) {
              sawFirstToken = true;
              call.markFirstToken();
            }
            if (info.usage) lastUsage = info.usage;
            nl = lineBuffer.indexOf('\n');
          }
        }
        if (lineBuffer.trim()) {
          const info = sniffSseLine(lineBuffer);
          if (info.usage) lastUsage = info.usage;
        }
        call.finish(call.signal.aborted ? 'aborted' : 'completed', lastUsage, 200);
        if (!res.writableEnded) res.end();
      } catch (streamError) {
        void reader.cancel().catch(() => undefined);
        const aborted = call.signal.aborted || clientAbort.signal.aborted;
        call.finish(aborted ? 'aborted' : 'error', lastUsage, aborted ? 499 : 502, streamError instanceof Error ? streamError.message : 'Stream interrupted');
        if (!res.writableEnded) res.end();
      } finally {
        reader.releaseLock();
      }
    } catch (error) {
      const { status, code, message } = errorStatusFor(error);
      sendJson(res, status, { error: { message, type: 'connector_error', code } });
    } finally {
      res.off('close', onClose);
    }
  }

  private async handleEmbeddings(
    req: IncomingMessage,
    res: ServerResponse,
    client: { clientId?: string; clientName: string },
  ): Promise<void> {
    const clientAbort = new AbortController();
    const onClose = () => {
      if (!res.writableEnded) clientAbort.abort(new Error('Client disconnected.'));
    };
    res.on('close', onClose);

    try {
      const body = await readJsonBody(req);
      if (body.input === undefined) {
        throw new ChatError('Field "input" is required for embeddings.', 'provider_invalid_request');
      }
      const call = await this.core.openEmbeddings(body, {
        source: 'api',
        clientId: client.clientId,
        clientName: client.clientName,
        endpoint: '/v1/embeddings',
        signal: clientAbort.signal,
      });
      const text = await call.response.text();
      let usage: ConnectionTokenUsage | undefined;
      try {
        const parsed: unknown = JSON.parse(text);
        if (isRecord(parsed)) usage = extractUsageFromPayload(parsed.usage);
      } catch {
        // Ignore non-JSON usage.
      }
      call.finish('completed', usage, call.response.status);
      res.writeHead(call.response.status, {
        'Content-Type': call.response.headers.get('content-type') ?? 'application/json; charset=utf-8',
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'no-store',
      });
      res.end(text);
    } catch (error) {
      const { status, code, message } = errorStatusFor(error);
      sendJson(res, status, { error: { message, type: 'connector_error', code } });
    } finally {
      res.off('close', onClose);
    }
  }
}
