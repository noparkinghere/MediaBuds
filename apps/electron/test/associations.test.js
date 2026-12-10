const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { mediaExtensions } = require('@mediabuds/core');

test('the installer and default-app guide cover the same media extensions', () => {
  const installer = fs.readFileSync(path.join(__dirname, '../build/file-associations.nsh'), 'utf8');
  const registered = [...installer.matchAll(/^\s*!insertmacro \$\{OP\} "([a-z0-9]+)"/gm)].map((match) => match[1]);
  assert.deepEqual(registered.sort(), Object.values(mediaExtensions).flat().sort());
});
