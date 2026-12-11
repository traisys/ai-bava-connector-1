const test = require('node:test');
const assert = require('node:assert/strict');
const { mkdtemp, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');

const {
  ProviderCatalogStore,
  ProviderKeyStore,
  ProviderRegistryStore,
} = require('../dist/backend/providers/index.cjs');
const {
  ClientProfileStore,
  ConnectorSettingsStore,
  ModelAliasStore,
  ResourceUsageStore,
} = require('../dist/backend/storage/connector-stores.cjs');
const { ConnectionMonitor } = require('../dist/backend/connector/connection-monitor.cjs');
const { ConnectorCore } = require('../dist/backend/connector/connector-core.cjs');
const { UnifiedApiServer } = require('../dist/backend/connector/unified-api-server.cjs');

const mockEncryption = {
  async isAsyncEncryptionAvailable() { return true; },
  async encryptStringAsync(value) { return Buffer.from(`enc:${value}`, 'utf8'); },
  async decryptStringAsync(buf) { return { result: buf.toString('utf8').slice(4) }; },
};

async function startTestServer(port, fetchImpl) {
  const dir = await mkdtemp(join(tmpdir(), 'bava-connector-api-'));
  const registry = new ProviderRegistryStore(join(dir, 'providers.json'));
  const catalog = new ProviderCatalogStore(join(dir, 'models.json'));
  const keys = new ProviderKeyStore(dir, mockEncryption);
  const settings = new ConnectorSettingsStore(join(dir, 'settings.json'));
  const aliases = new ModelAliasStore(join(dir, 'aliases.json'));
  const clients = new ClientProfileStore(join(dir, 'clients.json'));
  const usage = new ResourceUsageStore(join(dir, 'usage.json'));
  const monitor = new ConnectionMonitor();

  await Promise.all([
    registry.load(),
    catalog.load(),
    settings.load(),
    aliases.load(),
    clients.load(),
    usage.load(),
  ]);
  await settings.updateApi({ host: '127.0.0.1', port, requireAuth: true });
  await keys.for('openrouter', 'OpenRouter').replace('sk-or-test-key-999999');

  const core = new ConnectorCore(registry, catalog, keys, settings, aliases, clients, usage, monitor, fetchImpl);
  const server = new UnifiedApiServer(core, '0.1.0');
  const status = await server.start();
  const defaultClient = clients.list()[0];

  return {
    core,
    server,
    status,
    token: defaultClient.token,
    clientName: defaultClient.name,
    cleanup: async () => {
      await server.stop();
      await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    },
  };
}

test('UnifiedApiServer serves /health, auth-protected /v1/models, chat completions (JSON + SSE), and embeddings', async () => {
  const mockFetch = async (url, init) => {
    const body = JSON.parse(init.body);
    if (String(url).endsWith('/embeddings')) {
      return new Response(JSON.stringify({
        object: 'list',
        data: [{ object: 'embedding', index: 0, embedding: [0.1, 0.2, 0.3] }],
        usage: { prompt_tokens: 4, total_tokens: 4 },
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (body.stream === true) {
      const sse = [
        'data: {"id":"chatcmpl-1","choices":[{"index":0,"delta":{"content":"Hello "},"finish_reason":null}]}\n\n',
        'data: {"id":"chatcmpl-1","choices":[{"index":0,"delta":{"content":"Bava!"},"finish_reason":"stop"}],"usage":{"prompt_tokens":10,"completion_tokens":4,"total_tokens":14}}\n\n',
        'data: [DONE]\n\n',
      ].join('');
      return new Response(sse, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
    }
    return new Response(JSON.stringify({
      id: 'chatcmpl-json',
      object: 'chat.completion',
      model: body.model,
      choices: [{ index: 0, message: { role: 'assistant', content: 'Pong' }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 6, completion_tokens: 2, total_tokens: 8 },
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };

  const env = await startTestServer(18435, mockFetch);
  const base = `http://${env.status.host}:${env.status.port}`;
  try {
    // 1. /health does not require auth
    const healthRes = await fetch(`${base}/health`);
    assert.equal(healthRes.status, 200);
    const health = await healthRes.json();
    assert.equal(health.service, 'ai-bava-connector');
    assert.equal(health.status, 'ok');

    // 2. /v1/models rejects missing token when requireAuth=true
    const unauthRes = await fetch(`${base}/v1/models`);
    assert.equal(unauthRes.status, 401);

    // 3. /v1/models with valid client token returns models + alias
    await env.core.aliases.upsert('bava/coder', 'openrouter:baidu/ernie-5.5-flash-preview:free');
    const modelsRes = await fetch(`${base}/v1/models`, {
      headers: { Authorization: `Bearer ${env.token}` },
    });
    assert.equal(modelsRes.status, 200);
    const modelsJson = await modelsRes.json();
    assert.equal(modelsJson.object, 'list');
    assert.ok(modelsJson.data.some((m) => m.id === 'bava/coder'));
    const nvidiaExposed = modelsJson.data.find((m) => m.provider === 'nvidia');
    assert.ok(nvidiaExposed && nvidiaExposed.id.startsWith('nvidia:'), 'NVIDIA models must expose nvidia: prefix');
    assert.ok(nvidiaExposed.display_name.startsWith('NVIDIA NIM / '), 'Exposed models must include provider display_name');

    // 4. POST /v1/chat/completions (non-streaming via alias)
    const chatRes = await fetch(`${base}/v1/chat/completions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'bava/coder', messages: [{ role: 'user', content: 'Ping' }], stream: false }),
    });
    assert.equal(chatRes.status, 200);
    const chatJson = await chatRes.json();
    assert.equal(chatJson.choices[0].message.content, 'Pong');

    // 5. POST /v1/chat/completions (SSE streaming)
    const streamRes = await fetch(`${base}/v1/chat/completions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'bava/coder', messages: [{ role: 'user', content: 'Hi' }], stream: true }),
    });
    assert.equal(streamRes.status, 200);
    const sseText = await streamRes.text();
    assert.match(sseText, /Hello /);
    assert.match(sseText, /Bava!/);
    assert.match(sseText, /\[DONE\]/);

    // 6. POST /v1/embeddings
    const embedRes = await fetch(`${base}/v1/embeddings`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'openrouter:baidu/ernie-5.5-flash-preview:free', input: 'hello world' }),
    });
    assert.equal(embedRes.status, 200);
    const embedJson = await embedRes.json();
    assert.deepEqual(embedJson.data[0].embedding, [0.1, 0.2, 0.3]);

    // 7. Paid Lock returns 403
    await env.core.settings.updateCuration({ paidLock: true });
    const lockedRes = await fetch(`${base}/v1/chat/completions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'openrouter:baidu/ernie-5.5-flash-preview', messages: [{ role: 'user', content: 'Hi' }] }),
    });
    assert.equal(lockedRes.status, 403);

    // 8. ConnectionMonitor & ResourceUsage recorded client name & tokens
    const recent = env.core.monitor.recentList();
    assert.equal(recent.length, 3);
    assert.ok(recent.every((r) => r.clientName === env.clientName));
    const usageSnap = env.core.usage.snapshot();
    assert.equal(usageSnap.total.succeeded, 3);
    assert.equal(usageSnap.total.totalTokens, 26); // 8 + 14 + 4
    assert.equal(usageSnap.byClient[env.clientName].requests, 3);
  } finally {
    await env.cleanup();
  }
});
