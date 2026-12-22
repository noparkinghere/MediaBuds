const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { mediaExtensions } = require('@mediabuds/core');

test('only explicit changes still pending in Windows are applied', () => {
  const { changes } = require('../src/windows-defaults');
  const empty = { add: [], remove: [] };
  assert.deepEqual(changes(['jpg'], ['jpg'], ['mp4']), empty);
  assert.deepEqual(changes([], [], ['flv']), empty);
  assert.deepEqual(changes(['mp4'], ['mp4', 'flv'], ['mp4', 'flv']), empty);
  assert.deepEqual(changes(['jpg'], ['flv'], ['jpg', 'mp4']), { add: ['flv'], remove: ['jpg'] });
});

test('OpenWith candidates without a matching user choice remain pending', () => {
  const { confirmedDefaults } = require('../src/windows-defaults');
  const output = 'avif|\r\nmp4|MediaBuds.mp4\r\nmov|Other.Player\r\nogg|Applications\\MediaBuds.exe\r\n';
  assert.deepEqual(confirmedDefaults(output), ['mp4', 'ogg']);
});

test('the installer and default-app guide cover the same media extensions', () => {
  const installer = fs.readFileSync(path.join(__dirname, '../build/file-associations.nsh'), 'utf8');
  const registered = [...installer.matchAll(/^\s*!insertmacro \$\{OP\} "([a-z0-9]+)"/gm)].map((match) => match[1]);
  assert.deepEqual(registered.sort(), Object.values(mediaExtensions).flat().sort());
});

test('the assisted installer offers a checked, user-controlled desktop shortcut', () => {
  const { nsis } = require('../package.json').build;
  assert.equal(nsis.oneClick, false);
  assert.equal(nsis.createDesktopShortcut, 'always');
  const installer = fs.readFileSync(path.join(__dirname, '..', nsis.include), 'utf8');
  assert.match(installer, /!macro customPageAfterChangeDir\b/);
  assert.match(installer, /StrCpy \$mbDesktopChoice \$\{BST_CHECKED\}/);
  assert.match(installer, /NSD_SetState\} \$mbDesktopBox \$mbDesktopChoice/);
  assert.match(installer, /NSD_GetState\} \$mbDesktopBox \$mbDesktopChoice/);
  assert.match(installer, /!define \/redef isNoDesktopShortcut "\$mbDesktopChoice == 0"/);
  assert.ok(installer.includes('创建桌面快捷方式') && installer.includes('Create a desktop shortcut'));
});
