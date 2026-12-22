const assert = require('node:assert/strict');
const test = require('node:test');
const { bounds, hit, move, bitmap } = require('../../../packages/ui/src/photo-graphics');
const { pictureBytes } = require('../src/media-actions');

const pen = {
  type: 'pen', x: 10, y: 10, x2: 50, y2: 20, width: 4,
  points: [{ x: 10, y: 10 }, { x: 28, y: 70 }, { x: 50, y: 20 }]
};

test('a stroke uses its full path for hit-testing and stays within the oriented photo', () => {
  assert.deepEqual(bounds(pen), { x: 8, y: 8, w: 44, h: 64 });
  assert.equal(hit([pen], { x: 28, y: 70 }, 1), 0);
  assert.equal(hit([pen], { x: 28, y: 18 }, 1), -1);
  assert.equal(hit([pen], { x: 28, y: 76 }, 0), -1);
  assert.equal(hit([{ ...pen, type: 'highlight' }], { x: 28, y: 76 }, 0), 0);
  const shifted = move(pen, -30, 80, { width: 100, height: 90 });
  assert.deepEqual(shifted.points, [{ x: 2, y: 28 }, { x: 20, y: 88 }, { x: 42, y: 38 }]);
  assert.deepEqual(pen.points[1], { x: 28, y: 70 });
  assert.equal(move(pen, 0, 0, { width: 100, height: 90 }), pen);
});

test('selection resolves the topmost mark, narrow lines and multiline text', () => {
  const ctx = { measureText: text => ({ width: text.length * 11 }) };
  const text = { type: 'text', text: 'A\n中文', size: 20, x: 0, y: 0 };
  const line = { type: 'arrow', x: 55, y: 55, x2: 5, y2: 5, width: 2 };
  assert.equal(bounds(text, ctx).w, 22);
  assert.equal(hit([text, line], { x: 11, y: 11 }, 0, ctx), 1);
  assert.equal(hit([text, line], { x: 19, y: 45 }, 0, ctx), 0);
  assert.equal(hit([text, line], { x: 45, y: 16 }, 1, ctx), -1);
  const number = { ...text, type: 'number', x: 36, y: 27 };
  assert.equal(hit([number], { x: 25, y: 27 }, 0, ctx), 0);
});

test('BMP preserves colors in bottom-up padded rows and is accepted only under the BMP extension', () => {
  const image = { width: 2, height: 2, getContext: () => ({
    getImageData: () => ({ data: [
      255, 0, 0, 255, 0, 255, 0, 255,
      0, 0, 255, 255, 30, 40, 50, 255
    ] })
  }) };
  const bytes = bitmap(image);
  const result = pictureBytes('bmp', bytes.buffer);
  assert.equal(result.readUInt32LE(2), 70);
  assert.equal(result.readUInt32LE(10), 54);
  assert.equal(result.readUInt32LE(18), 2);
  assert.equal(result.readUInt32LE(22), 2);
  assert.deepEqual([...result.subarray(54)], [255, 0, 0, 50, 40, 30, 0, 0, 0, 0, 255, 0, 255, 0, 0, 0]);
  assert.throws(() => pictureBytes('png', bytes.buffer));
  bytes[2]--;
  assert.throws(() => pictureBytes('bmp', bytes.buffer));
  assert.throws(() => bitmap({ width: 5000, height: 5000 }), /64 MB/);
});
