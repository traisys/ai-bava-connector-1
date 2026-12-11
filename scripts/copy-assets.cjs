const { copyFileSync, mkdirSync } = require('node:fs');
const { dirname } = require('node:path');

for (const relative of ['index.html']) {
  const target = `dist/frontend/${relative}`;
  mkdirSync(dirname(target), { recursive: true });
  copyFileSync(`src/frontend/${relative}`, target);
}
