const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const { PlayOrder, parseLyrics, activeLine } = require('../../../packages/ui/src/music-tools');
const { pictureBytes, registerMediaActions } = require('../src/media-actions');

test('LRC supports offsets, repeated stamps, bilingual lines, plain text and timed navigation', () => {
  const lines = parseLyrics('[ar:MediaBuds]\n[offset:+100]\n[00:03.5][01:03.500]Chorus\n[00:03.50]合唱\n[00:01:20]Verse');
  assert.deepEqual(lines.map(line => line.content), ['Verse', 'Chorus\n合唱', 'Chorus']);
  assert.equal(activeLine(lines, 0.1), -1);
  assert.equal(activeLine(lines, 1.2), 0);
  assert.equal(activeLine(lines, 3.4), 1);
  assert.equal(activeLine(lines, 64), 2);
  assert.deepEqual(parseLyrics('Words without timing\n[00:66]Invalid'), []);
  assert.equal(parseLyrics('[offset:-500]\n[00:02]Delayed')[0].time, 2.5);
});

test('Default order stops after the last track, manual navigation wraps, and repeat is opt-in', () => {
  const order = new PlayOrder();
  const ids = ['a', 'b', 'c'];
  order.sync(ids, 'c', 'sequence');
  assert.equal(order.take(1, true), undefined);
  assert.equal(order.take(1, false), 'a');
  order.sync(ids, 'c', 'repeat');
  assert.equal(order.take(1, true), 'a');
  order.sync(ids, 'b', 'one');
  assert.equal(order.take(1, true), 'b');
  assert.equal(order.take(1, false), 'c');
  order.sync(['c'], 'c', 'repeat');
  assert.equal(order.take(1, true), 'c');
  order.sync([], 'missing', 'repeat');
  assert.equal(order.take(1, true), undefined);
});

test('Up Next deduplicates, precedes repeat, retains manual history and drops unavailable songs', () => {
  const order = new PlayOrder();
  const ids = ['a', 'b', 'c', 'd'];
  order.sync(ids, 'a', 'one');
  for (const id of ['a', 'missing', 'c', 'b', 'b']) order.enqueue(id);
  order.enqueue('d', true);
  assert.deepEqual(order.priority, ['d', 'c', 'b']);
  assert.equal(order.peek(), 'd');
  assert.equal(order.take(1, true), 'd');
  order.sync(ids, 'd', 'one');
  assert.equal(order.take(-1, false), 'a');
  order.sync(ids, 'a', 'one');
  assert.equal(order.take(1, false), 'd');
  order.sync(['a', 'b', 'd'], 'd', 'sequence');
  assert.deepEqual(order.priority, ['b']);
  order.reset();
  assert.deepEqual(order.priority, []);
});

test('Shuffle draws a full round without duplicates, with a stable preview and reversible history', () => {
  const order = new PlayOrder(() => 0.33);
  const ids = ['a', 'b', 'c', 'd', 'e'];
  const seen = ['b'];
  order.sync(ids, 'b', 'shuffle');
  for (let i = 1; i < ids.length; i++) {
    const preview = order.peek();
    const id = order.take(1, true);
    assert.equal(id, preview);
    assert(!seen.includes(id));
    seen.push(id);
    order.sync(ids, id, 'shuffle');
  }
  assert.notEqual(order.peek(), seen.at(-1));
  const previous = order.take(-1, false);
  assert.equal(previous, seen.at(-2));
  order.sync(ids, previous, 'shuffle');
  assert.equal(order.take(1, false), seen.at(-1));
});

test('Only registered files are addressable, and original files cannot be overwritten', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mediabuds-picture-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const photo = path.join(dir, 'test & 1.png');
  const original = fs.readFileSync(path.join(__dirname, '../assets/app.png'));
  fs.writeFileSync(photo, original);
  fs.writeFileSync(path.join(dir, 'song.mp3'), 'audio');
  fs.mkdirSync(path.join(dir, 'folder.png'));
  const ipc = {};
  let destination, written, fileList, available = true;
  registerMediaActions({
    handle: (key, handler) => { ipc[key] = handler; },
    store: { pathFor: id => id === 'photo' ? photo : null, import: items => { fileList = items; } },
    window: () => null, dialog: { showSaveDialog: async () => ({ filePath: destination, canceled: !destination }) },
    ClipboardItem: class { constructor(value) { this.payload = value; } },
    clipboard: {
      has: async type => available && (type === 'text/plain' ? typeof written === 'string' : Boolean(written[type])),
      writeText: async text => { written = text; },
      write: async list => { written = list[0].payload; }
    }
  });
  const png = Uint8Array.from(original).buffer;
  await ipc.putPicture('photo', 'copy', 'png', png);
  assert.deepEqual(Buffer.from(await written['image/png'].arrayBuffer()), original);
  available = false;
  await assert.rejects(ipc.putPicture('photo', 'copy', 'png', png), /剪贴板/);
  available = true;
  assert.throws(() => pictureBytes('jpg', png));
  assert.throws(() => pictureBytes('svg', png));
  assert.throws(() => pictureBytes('png', new ArrayBuffer(20)));
  await assert.rejects(ipc.putPicture('missing', 'copy', 'png', png));
  await assert.rejects(ipc.mediaFile(photo, 'path'));
  await ipc.mediaFile('photo', 'path');
  assert.equal(written, photo);
  await ipc.mediaFile('photo', 'file');
  assert.equal(written['text/uri-list'], require('node:url').pathToFileURL(photo).href);
  await ipc.mediaFile('photo', 'siblings');
  assert.deepEqual(fileList, [photo]);
  assert.equal(await ipc.mediaFile('photo', 'original'), false);
  destination = photo;
  await assert.rejects(ipc.putPicture('photo', 'save', 'png', png));
  await assert.rejects(ipc.mediaFile('photo', 'original'));
  destination = path.join(dir, 'copy.png');
  assert.equal(await ipc.mediaFile('photo', 'original'), true);
  assert.deepEqual(fs.readFileSync(destination), original);
  assert.deepEqual(fs.readFileSync(photo), original);
});

test('Embedded lyrics accept custom MP3 and WebM tags while preferring standard lyrics', async () => {
  const { embeddedLyrics } = await import('../../../packages/ui/src/media-tags.mjs');
  const lyrics = '[00:01.25]蓝天\n[00:04.50]Blue Sky';
  for (const id of ['TXXX:USLT', 'TXXX:lyrics', 'track:LYRICS']) {
    const native = { tags: [{ id: 'TXXX:COMMENT', value: 'Not lyrics' }, { id, value: lyrics }] };
    assert.deepEqual(parseLyrics(embeddedLyrics({}, native)).map(line => line.time), [1.25, 4.5]);
    assert.equal(embeddedLyrics({ lyrics: [{ text: 'Official' }] }, native), 'Official');
  }
  assert.equal(embeddedLyrics({}, { tags: [{ id: 'TXXX:LYRICS', value: { title: 'Unknown' } }] }), '');
});

test('Tag reader uses bounded pages on desktop and mobile, stops on cancellation and keeps timed lyrics', async t => {
  const { wav } = require('../../../scripts/audio-fixture');
  const { music } = await import('../../../packages/ui/src/media-tags.mjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mediabuds-tags-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const name = 'tags.wav';
  wav(path.join(dir, name), 12);
  const bytes = fs.readFileSync(path.join(dir, name));
  const item = { name, size: bytes.length };
  const seen = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const address = new URL(url);
    const mobile = address.protocol === 'https:';
    const region = mobile ? address.searchParams.get('segment') : options.headers.Range.slice(6);
    if (mobile) assert.equal(options.headers, undefined);
    const [start, end] = region.split('-').map(Number);
    assert.ok(end < item.size && end - start < 128 * 1024);
    seen.push(start);
    return new Response(bytes.subarray(start, end + 1), { status: mobile ? 200 : 206 });
  });
  for (const url of ['mediabuds://media/id', 'https://mediabuds.local/media/id']) {
    const controller = new AbortController();
    seen.length = 0;
    const tags = await music(url, item, controller.signal);
    assert.equal(tags.artist, 'MediaBuds');
    assert.equal(tags.title, 'Morning Light');
    assert.equal(tags.cover.type, 'image/png');
    assert.deepEqual(parseLyrics(tags.lyrics).map(line => line.time), [0, 2]);
    assert.ok(seen.length > 1);
    assert.equal(new Set(seen).size, seen.length);
    const count = seen.length;
    controller.abort();
    await assert.rejects(music(url, item, controller.signal));
    assert.equal(seen.length, count);
  }
});
