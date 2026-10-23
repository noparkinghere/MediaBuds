const test = require('node:test');
const assert = require('node:assert/strict');
const { mediaKind, rangeFor } = require('../index');

test('recognizes local audio, video and common images', () => {
  assert.equal(mediaKind('a.FLAC'), 'audio');
  assert.equal(mediaKind('movie.MKV'), 'video');
  assert.equal(mediaKind('photo.JPEG'), 'image');
  assert.equal(mediaKind('photo.webp'), 'image');
  assert.equal(mediaKind('notes.txt'), null);
});

test('range calculation bounds reads and rejects invalid ranges', () => {
  assert.deepEqual(rangeFor('bytes=8-', 100, 10), { start: 8, end: 17, partial: true });
  assert.equal(rangeFor('bytes=100-', 100), null);
  assert.equal(rangeFor('bytes=-5', 100), null);
});
