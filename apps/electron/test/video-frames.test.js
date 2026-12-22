const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { adjacentFrame } = require('../../../packages/ui/src/video-step');

function sequence(points, duration) {
  const frames = points.map(timestamp => ({ timestamp, duration }));
  const end = points.at(-1) + 7;
  const read = async time => {
    assert.ok(time >= 0 && time <= end);
    return frames.findLast(frame => frame.timestamp <= time) || frames[0];
  };
  return { frames, step: (at, direction) => adjacentFrame(frames[at], direction, end, read) };
}

test('stepping walks real presentation times in both directions regardless of the duration estimate', async () => {
  const times = [0, 33333, 50000, 166667, 200000, 233333, 250000, 366667, 400000, 401000, 408123, 902001];
  for (const duration of [null, -1, 0, Infinity, 1, 16667, 50000, 190000, 800000]) {
    const { frames, step } = sequence(times, duration);
    for (let i = 0; i < times.length; i++) {
      assert.equal(await step(i, -1), frames[i - 1] ?? null);
      assert.equal(await step(i, 1), frames[i + 1] ?? null);
    }
  }
});

test('frame steps cover fractional, high and slow frame rates, nonzero starts and one-frame clips', async () => {
  for (const fps of [2, 24000 / 1001, 25, 30000 / 1001, 60, 120]) {
    const times = Array.from({ length: 75 }, (_, n) => 12004 + Math.round(n * 1e6 / fps));
    const { frames, step } = sequence(times, Math.round(1e6 / fps));
    assert.equal(await step(0, -1), null);
    assert.equal(await step(74, 1), null);
    for (let i = 1; i < times.length; i++) {
      assert.equal(await step(i, -1), frames[i - 1]);
      assert.equal(await step(i - 1, 1), frames[i]);
    }
  }
  const { step } = sequence([0], 2e6);
  assert.equal(await step(0, -1), null);
  assert.equal(await step(0, 1), null);
});

test('local MP4 index resolves presentation order across B-frames and releases file access', async () => {
  const { open } = await import('../../../packages/ui/src/video-index.mjs');
  const bytes = fs.readFileSync(path.join(__dirname, 'fixtures/steps.mp4'));
  const abort = new AbortController();
  const table = await open('fixture', bytes.length, abort.signal, async (url, start, end, signal) => {
    assert.equal(url, 'fixture');
    assert.equal(signal, abort.signal);
    assert.ok(start >= 0 && end <= bytes.length && end > start);
    return bytes.subarray(start, end);
  });
  try {
    let frame = await table.at(0);
    for (const n of [2, 3, 10, 12, 14, 15, 22, 24, 26, 27, 34]) {
      frame = await adjacentFrame(frame, 1, 13000000, table.at);
      assert.equal(frame.timestamp, Math.round(n * 1e6 / 60));
    }
  } finally { abort.abort(); }
  await assert.rejects(table.at(0));
});
