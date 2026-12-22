const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { mediaPathsFromArgs, planMediaWindows, windowPosition } = require('../src/external-open');

test('system file arguments only include existing supported media files', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mediabuds-open-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const video = path.join(root, 'sample clip.MP4');
  const audio = path.join(root, 'track.wav');
  const text = path.join(root, 'notes.txt');
  const image = path.join(root, 'picture.PNG');
  for (const source of [video, audio, image, text]) fs.writeFileSync(source, 'sample');
  assert.deepEqual(mediaPathsFromArgs(['--smoke-open', root, video, video, audio, image, text, path.join(root, 'missing.mp4')]), [video, audio, image]);
});

test('photo windows accept registered images, preserve order and group only overflow', () => {
  const planPhotoWindows = (items, ids, list) => planMediaWindows(items, ids, list, 'image');
  const ids = Array.from({ length: 43 }, (_, index) => 'photo-' + index);
  const items = ids.map(id => ({ id, kind: 'image' })).concat({ id: 'other', kind: 'video' });
  assert.throws(() => planPhotoWindows(items, [], 'default'));
  assert.throws(() => planPhotoWindows(items, ['unknown'], 'default'));
  assert.throws(() => planPhotoWindows(items, ['other'], 'default'));
  assert.throws(() => planPhotoWindows(items, ['photo-0'], {}));
  assert.deepEqual(planPhotoWindows(items, ['photo-2', 'photo-2', 'photo-1'], 'all'), [
    { id: 'photo-2', listId: 'all', group: null }, { id: 'photo-1', listId: 'all', group: null }
  ]);
  const windows = planPhotoWindows(items, ids, 'default');
  assert.equal(windows.length, 8);
  assert.equal(windows[7].id, 'photo-7');
  assert.deepEqual(windows[7].group, ids.slice(7));
  assert.deepEqual(windows.flatMap(item => item.group || [item.id]), ids);
});

test('photo positions stay on screen and avoid filling an existing slot after a window closes', () => {
  const screen = { x: -1440, y: -120, width: 1440, height: 960 };
  const original = { x: -940, y: 200, width: 860, height: 580 };
  const first = windowPosition(screen, original, 1);
  assert.notDeepEqual(first, windowPosition(screen, original, 1, [first]));
  for (const target of [original, { ...original, x: 500, y: 4000 }]) {
    for (let offset = 1; offset <= 30; offset++) {
      const { x, y } = windowPosition(screen, target, offset);
      assert.ok(x >= screen.x && x + target.width <= 0);
      assert.ok(y >= screen.y && y + target.height <= 840);
    }
  }
  assert.deepEqual(windowPosition(screen, screen, 3), { x: -1440, y: -120 });
});

test('video windows require registered video IDs, keep playlist context and preserve the batch order', () => {
  const items = Array.from({ length: 12 }, (_, i) => ({ id: String(i), kind: 'video' }));
  items.push({ id: 'photo', kind: 'image' });
  assert.throws(() => planMediaWindows(items, ['0'], 'default', 'audio'));
  assert.throws(() => planMediaWindows(items, ['photo'], 'all', 'video'));
  assert.throws(() => planMediaWindows(items, ['0', 'missing'], 'all', 'video'));
  const selection = items.filter(item => item.kind === 'video').map(item => item.id).reverse();
  const windows = planMediaWindows(items, selection, 'movies', 'video');
  assert.equal(windows.length, 8);
  assert.ok(windows.every(window => window.listId === 'movies'));
  assert.deepEqual(windows.flatMap(window => window.group || [window.id]), selection);
});
