const test = require('node:test');
const assert = require('node:assert/strict');
const { readdirSync, readFileSync, statSync } = require('node:fs');
const { join, relative } = require('node:path');

function walkFiles(dir) {
  const results = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) results.push(...walkFiles(full));
    else if (/\.(?:cts|mts|ts|tsx)$/.test(entry)) results.push(full);
  }
  return results;
}

const root = join(__dirname, '..');

test('shared layer has zero imports from electron, node:*, backend, or frontend', () => {
  const files = walkFiles(join(root, 'src', 'shared'));
  assert.ok(files.length > 0);
  for (const file of files) {
    const src = readFileSync(file, 'utf8');
    const rel = relative(root, file);
    assert.doesNotMatch(src, /from\s+['"](?:electron|node:)/, `${rel} must not import electron or node:*`);
    assert.doesNotMatch(src, /from\s+['"][^'"]*(?:backend|frontend)\//, `${rel} must not import backend or frontend`);
  }
});

test('backend domain layers (providers, connector, storage, chat) never import electron or backend/app', () => {
  for (const sub of ['providers', 'connector', 'storage', 'chat']) {
    const files = walkFiles(join(root, 'src', 'backend', sub));
    assert.ok(files.length > 0, `Expected files in src/backend/${sub}`);
    for (const file of files) {
      const src = readFileSync(file, 'utf8');
      const rel = relative(root, file);
      assert.doesNotMatch(src, /from\s+['"]electron['"]/, `${rel} must remain Electron-independent`);
      assert.doesNotMatch(src, /from\s+['"][^'"]*\/app\//, `${rel} must not depend on backend/app`);
    }
  }
});
