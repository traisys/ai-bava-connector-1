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

async function bootStores(dir, fetchImpl) {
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

  const core = new ConnectorCore(registry, catalog, keys, settings, aliases, clients, usage, monitor, fetchImpl);
  return { core, registry, catalog, keys, settings, aliases, clients, usage, monitor };
}

test('AI Bava Coder integration: SSE Tool Calling pass-through via bava/coder alias and Live Monitor Abort', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'bava-connector-int-'));
  let upstreamAborted = false;

  const mockFetch = async (_url, init) => {
    const body = JSON.parse(init.body);
    const prompt = body.messages[body.messages.length - 1].content;

    if (prompt === 'HOLD_STREAM') {
      const stream = new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode(
            'data: {"id":"hold-1","choices":[{"index":0,"delta":{"content":"Working..."},"finish_reason":null}]}\n\n',
          ));
          init.signal.addEventListener('abort', () => {
            upstreamAborted = true;
            controller.error(new Error('Aborted'));
          }, { once: true });
        },
      });
      return new Response(stream, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
    }

    // Streaming Tool Calling pass-through
    const sse = [
      'data: {"id":"tc-1","choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"call_1","type":"function","function":{"name":"read_file","arguments":"{\\"path\\":"}}]},"finish_reason":null}]}\n\n',
      'data: {"id":"tc-1","choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"function":{"arguments":"\\"README.md\\"}"}}]},"finish_reason":"tool_calls"}],"usage":{"prompt_tokens":20,"completion_tokens":12,"total_tokens":32}}\n\n',
      'data: [DONE]\n\n',
    ].join('');
    return new Response(sse, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
  };

  let server;
  try {
    const booted = await bootStores(dir, mockFetch);
    await booted.settings.updateApi({ host: '127.0.0.1', port: 18436, requireAuth: true });
    await booted.keys.for('openrouter', 'OpenRouter').replace('sk-or-integration-test-001');
    await booted.aliases.upsert('bava/coder', 'openrouter:baidu/ernie-5.5-flash-preview:free', 'Coder slot');
    const coderClient = booted.clients.list().find((c) => c.name === 'AI Bava Coder');
    assert.ok(coderClient, 'Default AI Bava Coder client profile should exist');

    server = new UnifiedApiServer(booted.core, '0.1.2');
    await server.start();
    const base = 'http://127.0.0.1:18436';

    // 1. Streaming Tool Calling through bava/coder alias
    const tcRes = await fetch(`${base}/v1/chat/completions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${coderClient.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: 'bava/coder',
        stream: true,
        messages: [{ role: 'user', content: 'Read README.md' }],
        tools: [{ type: 'function', function: { name: 'read_file', parameters: { type: 'object' } } }],
      }),
    });
    assert.equal(tcRes.status, 200);
    const tcBody = await tcRes.text();
    assert.match(tcBody, /"name":"read_file"/);
    assert.match(tcBody, /README\.md/);
    assert.match(tcBody, /"finish_reason":"tool_calls"/);

    // 2. Mid-stream Abort via Live Connections Monitor
    const holdPromise = fetch(`${base}/v1/chat/completions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${coderClient.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: 'bava/coder',
        stream: true,
        messages: [{ role: 'user', content: 'HOLD_STREAM' }],
      }),
    });
    const holdRes = await holdPromise;
    assert.equal(holdRes.status, 200);

    // Wait briefly until active connection is registered, then abort from monitor
    let activeId;
    for (let i = 0; i < 20 && !activeId; i++) {
      activeId = booted.monitor.activeList()[0]?.id;
      if (!activeId) await new Promise((r) => setTimeout(r, 25));
    }
    assert.ok(activeId, 'Expected active stream in ConnectionMonitor');
    assert.equal(booted.monitor.abort(activeId), true);
    await holdRes.text().catch(() => undefined);
    assert.equal(upstreamAborted, true, 'Upstream fetch signal must be aborted');
    assert.equal(booted.monitor.activeList().length, 0);
    assert.equal(booted.monitor.recentList()[0].phase, 'aborted');

    await server.stop();
    server = undefined;

    // 3. Persistence across full restart
    const reloaded = await bootStores(dir, mockFetch);
    assert.equal(reloaded.settings.get().api.port, 18436);
    assert.equal(reloaded.settings.get().api.requireAuth, true);
    assert.equal(reloaded.aliases.resolve('bava/coder')?.targetModelId, 'openrouter:baidu/ernie-5.5-flash-preview:free');
    assert.equal(await reloaded.keys.read('openrouter', 'OpenRouter'), 'sk-or-integration-test-001');
    assert.equal(reloaded.clients.authenticate(coderClient.token)?.name, 'AI Bava Coder');
    assert.equal(reloaded.usage.snapshot().total.totalTokens, 32);
  } finally {
    if (server) await server.stop();
    await rm(dir, { recursive: true, force: true });
  }
});
