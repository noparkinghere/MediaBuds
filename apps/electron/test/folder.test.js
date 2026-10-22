const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { collectMedia } = require('../src/folder');

test('folder import hides the chosen root and retains nested and empty directories', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mediabuds-folder-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, 'Season 1', 'Empty'), { recursive: true });
  fs.writeFileSync(path.join(root, 'episode2.mp4'), 'x');
  fs.writeFileSync(path.join(root, 'Season 1', 'episode10.mp4'), 'x');
  const result = collectMedia(root);
  assert.deepEqual(result.entries.map((entry) => [path.basename(entry.source), entry.folderPath]),
    [['episode2.mp4', ''], ['episode10.mp4', 'Season 1']]);
  assert.deepEqual(result.folders, ['Season 1', 'Season 1/Empty']);
});

test('flat folder import creates no directory nodes', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mediabuds-flat-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.writeFileSync(path.join(root, 'episode2.mp4'), 'x');
  fs.writeFileSync(path.join(root, 'episode10.mp4'), 'x');
  const result = collectMedia(root);
  assert.deepEqual(result.folders, []);
  assert.deepEqual(result.entries.map((item) => [path.basename(item.source), item.folderPath]),
    [['episode2.mp4', ''], ['episode10.mp4', '']]);
});
