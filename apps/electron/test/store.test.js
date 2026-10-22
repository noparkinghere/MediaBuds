const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { MediaStore } = require('../src/store');

test('folder playlist keeps its own directory tree when the same file is imported again', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mediabuds-list-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const source = path.join(root, 'episode02.mp4');
  fs.writeFileSync(source, Buffer.from('sample'));
  const store = new MediaStore(path.join(root, 'data'));
  const [first] = store.import([{ source, folderPath: 'Season 1/Disc 1' }]);
  store.savePlaylists([{ id: 'list-1', name: '剧集', mediaIds: [first.id], paths: { [first.id]: first.folderPath },
    names: { [first.id]: '第二集' }, folders: ['Season 1', 'Season 1/Disc 1', '空目录'], treeVersion: 2 }]);

  const [second] = store.import([{ source, folderPath: 'Backup/Season 1' }]);
  assert.equal(second.id, first.id);
  assert.equal(second.folderPath, 'Backup/Season 1');
  const [rootFile] = store.import([{ source, folderPath: '' }]);
  assert.equal(rootFile.folderPath, '');
  assert.equal(store.list()[0].folderPath, 'Season 1/Disc 1');
  const saved = new MediaStore(path.join(root, 'data')).getPlaylists()[0];
  assert.deepEqual(saved.paths, { [first.id]: 'Season 1/Disc 1' });
  assert.deepEqual(saved.names, { [first.id]: '第二集' });
  assert.deepEqual(saved.folders, ['Season 1', 'Season 1/Disc 1', '空目录']);
  assert.equal(saved.treeVersion, 2);

  store.remove(first.id);
  assert.deepEqual(store.getPlaylists()[0].paths, {});
  assert.deepEqual(store.getPlaylists()[0].names, {});
  assert.deepEqual(store.getPlaylists()[0].folders, ['Season 1', 'Season 1/Disc 1', '空目录']);
});
