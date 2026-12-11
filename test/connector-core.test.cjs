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

const mockEncryption = {
  async isAsyncEncryptionAvailable() { return true; },
  async encryptStringAsync(value) { return Buffer.from(`enc:${value}`, 'utf8'); },
  async decryptStringAsync(buf) {
    const str = buf.toString('utf8');
    if (!str.startsWith('enc:')) throw new Error('bad cipher');
    return { result: str.slice(4) };
  },
};

async function createTestHarness(fetchImpl) {
  const dir = await mkdtemp(join(tmpdir(), 'bava-connector-core-'));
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
  return { dir, core, cleanup: () => rm(dir, { recursive: true, force: true }) };
}

test('ProviderRegistryStore supports add, update, custom headers, and remove', async () => {
  const h = await createTestHarness();
  try {
    const added = await h.core.registry.add({
      presetId: 'deepseek',
      name: 'DeepSeek Main',
      headers: { 'X-Custom': 'v1' },
    });
    assert.equal(added.id, 'deepseek');
    assert.equal(added.baseUrl, 'https://api.deepseek.com/v1');
    assert.equal(added.headers['X-Custom'], 'v1');

    const updated = await h.core.registry.update({
      id: added.id,
      name: 'DeepSeek Renamed',
      enabled: false,
      headers: { 'X-Custom': 'v2' },
    });
    assert.equal(updated.name, 'DeepSeek Renamed');
    assert.equal(updated.enabled, false);
    assert.equal(updated.headers['X-Custom'], 'v2');

    await h.core.registry.remove(added.id);
    assert.equal(h.core.registry.get(added.id), undefined);
  } finally {
    await h.cleanup();
  }
});

test('Model Aliases, Curation, and Paid Lock work deterministically', async () => {
  const h = await createTestHarness();
  try {
    await h.core.aliases.upsert('bava/coder', 'openrouter:baidu/ernie-5.5-flash-preview:free', 'Default free coder');
    await h.core.aliases.upsert('paid-slot', 'openrouter:baidu/ernie-5.5-flash-preview');

    const resolved = h.core.resolveTarget('bava/coder');
    assert.equal(resolved.aliasUsed, 'bava/coder');
    assert.equal(resolved.spec.id, 'openrouter:baidu/ernie-5.5-flash-preview:free');

    // Enable Paid Lock
    await h.core.settings.updateCuration({ paidLock: true, exposureMode: 'all' });
    assert.throws(() => h.core.resolveTarget('openrouter:baidu/ernie-5.5-flash-preview'), /Paid Lock/i);
    assert.throws(() => h.core.resolveTarget('bava/paid-slot'), /Paid Lock/i);

    const exposed = h.core.listExposedModels();
    assert.ok(exposed.some((m) => m.id === 'bava/coder'));
    assert.ok(!exposed.some((m) => m.id === 'bava/paid-slot'));
    assert.ok(exposed.every((m) => m.free === true));
  } finally {
    await h.cleanup();
  }
});

test('probeModel verifies streaming, TTFT, and tool calling using mocked fetch', async () => {
  let callCount = 0;
  const mockFetch = async (_url, init) => {
    callCount++;
    const body = JSON.parse(init.body);
    if (body.stream === true) {
      const sse = [
        'data: {"choices":[{"delta":{"content":"OK"},"finish_reason":null}]}\n\n',
        'data: {"choices":[{"delta":{},"finish_reason":"stop"}],"usage":{"prompt_tokens":5,"completion_tokens":2,"total_tokens":7}}\n\n',
        'data: [DONE]\n\n',
      ].join('');
      return new Response(sse, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
    }
    return new Response(JSON.stringify({
      choices: [{ message: { role: 'assistant', content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: 'ping_check', arguments: '{"ok":true}' } }] } }],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };

  const h = await createTestHarness(mockFetch);
  try {
    await h.core.keys.for('openrouter', 'OpenRouter').replace('sk-or-test-key-123456');
    const result = await h.core.probeModel('openrouter:baidu/ernie-5.5-flash-preview:free');
    assert.equal(callCount, 2);
    assert.equal(result.ok, true);
    assert.equal(result.streamingVerified, true);
    assert.equal(result.toolsVerified, true);
    assert.ok(typeof result.ttftMs === 'number' && result.ttftMs >= 1);

    // Persisted in catalog
    const spec = h.core.catalog.resolve('openrouter:baidu/ernie-5.5-flash-preview:free');
    assert.equal(spec.probe?.ok, true);
    assert.equal(spec.probe?.toolsVerified, true);
  } finally {
    await h.cleanup();
  }
});
