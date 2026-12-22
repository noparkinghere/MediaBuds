const test = require('node:test');
const assert = require('node:assert/strict');
const { fitVideoBounds } = require('../src/video-window');

const display = { workArea: { x: 0, y: 0, width: 1920, height: 1032 }, scaleFactor: 1 };
const original = { x: 340, y: 116, width: 1240, height: 800 };
const fit = (width, height, screen = display, origin = original) => fitVideoBounds(screen, origin, { width, height });

test('fit portrait and landscape video within the work area, excluding the taskbar', () => {
  assert.deepEqual(fit(1080, 1920), { x: 670, y: 0, width: 581, height: 1032 });
  assert.deepEqual(fit(1920, 1080), { x: 43, y: 0, width: 1835, height: 1032 });
  assert.deepEqual(fit(720, 720), { x: 600, y: 156, width: 720, height: 720 });
  assert.deepEqual(fit(3840, 1080), { x: 0, y: 246, width: 1920, height: 540 });
});

test('high DPI video size uses physical pixels and keeps the whole window on the selected display', () => {
  const screen = { workArea: { x: -1600, y: -120, width: 1600, height: 900 }, scaleFactor: 1.5 };
  assert.deepEqual(fit(1920, 1080, screen, { x: -1300, y: -70, width: 1000, height: 800 }),
    { x: -1440, y: -30, width: 1280, height: 720 });
  assert.deepEqual(fit(2160, 3840, screen, { x: -1700, y: -50, width: 320, height: 600 }),
    { x: -1598, y: -118, width: 504, height: 896 });
  assert.deepEqual(fit(720, 1280, screen, { x: -160, y: 520, width: 600, height: 400 }),
    { x: -482, y: -75, width: 480, height: 853 });
});

test('tiny videos, panoramas and narrow displays respect controls and never exceed the work area', () => {
  assert.deepEqual(fit(64, 36), { x: 694, y: 366, width: 533, height: 300 });
  assert.deepEqual(fit(80, 3000), { x: 800, y: 0, width: 320, height: 1032 });
  for (const [width, height] of [[1280, 680], [680, 1280], [280, 230], [1920, 1040]]) {
    const area = { x: 30, y: -40, width, height };
    for (const [w, h] of [[1, 1], [1080, 1920], [720, 1280], [4096, 2160], [150, 1400], [4096, 100]]) {
      const window = fit(w, h, { workArea: area, scaleFactor: 1.25 });
      assert.ok(window.x >= area.x && window.y >= area.y);
      assert.ok(window.width >= Math.min(320, width) && window.height >= Math.min(300, height));
      assert.ok(window.x + window.width <= area.x + width && window.y + window.height <= area.y + height);
    }
  }
});

test('missing or invalid video metadata never replaces the current window bounds', () => {
  for (const value of [0, -5, 1.5, 2 ** 32, Infinity, NaN, '1920', null, undefined]) {
    assert.equal(fit(value, 1080), null);
    assert.equal(fit(1920, value), null);
  }
  assert.equal(fitVideoBounds(display, original, null), null);
});
