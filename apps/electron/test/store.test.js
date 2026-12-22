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

test('successive Explorer imports append once without losing changes from other players', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mediabuds-open-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const store = new MediaStore(path.join(root, 'data'));
  const paths = ['first.mp4', '第二个.mp4', 'third.webm'].map(name => path.join(root, name));
  for (const file of paths) fs.writeFileSync(file, 'video');
  store.savePlaylists([{ id: 'default', name: '默认播放列表', mediaIds: [] }]);
  const [first] = store.importForPlayback([paths[0]]);
  const lists = store.getPlaylists();
  lists[0].names[first.id] = 'Custom title';
  lists[0].paths[first.id] = 'Season 1';
  store.savePlaylists(lists);
  const [, second, third] = store.importForPlayback(paths);
  const revision = store.revision;
  store.importForPlayback([paths[1]]);
  assert.equal(store.revision, revision);
  const [list] = store.getPlaylists();
  assert.deepEqual(list.mediaIds, [first.id, second.id, third.id]);
  assert.equal(list.names[first.id], 'Custom title');
  assert.equal(list.paths[first.id], 'Season 1');
});

test('temporary sharing violations retry once per rename, permanent failures keep the last committed playlist', t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'mediabuds-write-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const store = new MediaStore(directory);
  const rename = fs.renameSync;
  let attempts = 0;
  const lock = t.mock.method(fs, 'renameSync', (source, target) => {
    if (++attempts <= 2) throw Object.assign(new Error('Busy'), { code: 'EPERM' });
    return rename(source, target);
  });
  store.savePlaylists([{ id: 'first', name: 'first selection', mediaIds: [] }]);
  assert.equal(attempts, 3);
  assert.equal(store.revision, 1);
  const before = fs.readFileSync(store.playlistsFile);
  lock.mock.mockImplementation(() => { throw Object.assign(new Error('Locked'), { code: 'EBUSY' }); });
  assert.throws(() => store.savePlaylists([]), /Locked/);
  assert.equal(store.revision, 1);
  assert.deepEqual(fs.readFileSync(store.playlistsFile), before);
  assert.deepEqual(fs.readdirSync(directory), ['playlists.json']);
  lock.mock.restore();
});

test('a window waiting for a playlist lock cannot overwrite another window’s newer revision', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mediabuds-window-save-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const store = new MediaStore(dir);
  const rename = fs.renameSync;
  let calls = 0;
  const lock = t.mock.method(fs, 'renameSync', (source, target) => {
    if (++calls === 1) throw Object.assign(new Error('Access denied'), { code: 'EPERM' });
    return rename(source, target);
  });
  const waiting = store.savePlaylistsAtRevision([{ id: 'old', name: 'old' }], 0);
  const latest = await store.savePlaylistsAtRevision([{ id: 'new', name: 'new' }], 0);
  assert.equal(latest[0].name, 'new');
  assert.equal(await waiting, null);
  assert.equal(store.revision, 1);
  assert.equal(store.getPlaylists()[0].name, 'new');
  assert.equal(await store.savePlaylistsAtRevision([], 0), null);
  calls = 0;
  assert.deepEqual(await store.savePlaylistsAtRevision([], 1), []);
  assert.equal(calls, 2);
  assert.equal(store.revision, 2);
  assert.deepEqual(fs.readdirSync(dir), ['playlists.json']);
  lock.mock.restore();
});
