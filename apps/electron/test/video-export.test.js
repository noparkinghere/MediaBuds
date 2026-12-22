const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createSpeedOutput } = require('../src/media-output');

const fixture = path.join(__dirname, 'fixtures/steps.mp4');
const rates = [.5, .75, 1, 1.25, 1.5, 1.75, 2, 3];

async function planForFixture(rate, signal) {
  const { prepareExport } = await import('../../../packages/ui/src/video-index.mjs');
  const bytes = fs.readFileSync(fixture);
  return prepareExport('fixture', bytes.length, signal, async (_, start, end) => {
    signal.throwIfAborted();
    assert.ok(start >= 0 && end <= bytes.length && end > start);
    return bytes.subarray(start, end);
  }, rate);
}

test('MP4, MOV and MKV exports preserve packet order, codec and every frame at the selected speed', async () => {
  const { Input, BufferSource, MP4, QTFF, MATROSKA, EncodedPacketSink } = await import('mediabunny');
  const formats = { mp4: MP4, mov: QTFF, mkv: MATROSKA };
  const packets = async file => {
    const track = await file.getPrimaryVideoTrack();
    const frames = [];
    for await (const packet of new EncodedPacketSink(track).packets()) frames.push(packet);
    return frames;
  };
  const original = new Input({ formats: [MP4], source: new BufferSource(fs.readFileSync(fixture)) });
  const expected = await packets(original);
  original.dispose();
  for (const [ext, speed] of [['mp4', 1.75], ['mov', 1], ['mkv', .5]]) {
    const controller = new AbortController();
    const plan = await planForFixture(speed, controller.signal);
    assert.ok(plan.formats.includes(ext));
    const data = new Uint8Array(1024 * 1024);
    let size = 0;
    try {
      await plan.convert(ext, (chunk, offset) => {
        data.set(new Uint8Array(chunk), offset);
        size = Math.max(size, offset + chunk.byteLength);
      }, () => {});
      const file = new Input({ formats: Object.values(formats), source: new BufferSource(data.slice(0, size)) });
      try {
        assert.equal(await file.getFormat(), formats[ext]);
        assert.equal(await (await file.getPrimaryVideoTrack()).getCodec(), 'avc');
        assert.equal(await file.getPrimaryAudioTrack(), null);
        const actual = await packets(file);
        assert.equal(actual.length, expected.length);
        for (const [index, packet] of actual.entries()) {
          assert.ok(Math.abs(packet.timestamp - expected[index].timestamp / speed) < .002);
          assert.deepEqual(Buffer.from(packet.data), Buffer.from(expected[index].data));
        }
        // This variable-rate fixture ends with reordered B-frames. The container
        // duration includes the last frame, whose inferred length can vary by one tick.
        const duration = await file.getDurationFromMetadata();
        assert.ok(Math.abs(duration - 13 / speed) < .002, ext + ' duration ' + duration);
        assert.ok(Math.abs(await file.computeDuration() * speed - 13) < 1 / 60 + .002);
      } finally { file.dispose(); }
    } finally { controller.abort(); }
  }
});

test('a canceled conversion stops before finalizing, and sink failures reach the caller', async () => {
  const controller = new AbortController();
  const plan = await planForFixture(1, controller.signal);
  let writes = 0;
  await assert.rejects(plan.convert('avi', () => {}, () => {}), /Unsupported/);
  await assert.rejects(plan.convert('mp4', () => { writes++; }, time => {
    if (time > 1) controller.abort();
  }));
  assert.equal(writes, 0);
  const retry = new AbortController();
  try {
    const fresh = await planForFixture(2, retry.signal);
    await assert.rejects(fresh.convert('mov', () => { throw new Error('Disk full'); }, () => {}), /Disk full/);
  } finally { retry.abort(); }
});

test('tempo processing flushes short clips, keeps pitch and avoids accumulating rounding errors', async () => {
  const { createTempo } = await import('../../../packages/ui/src/video-export.mjs');
  const hz = 48000;
  for (const rate of rates.filter(speed => speed !== 1)) {
    for (const length of [231, 2 * hz + 313]) {
      const process = createTempo(hz, rate, .25);
      const data = new Float32Array(length * 2);
      for (let i = 0; i < length; i++)
        data[2 * i] = data[2 * i + 1] = Math.sin(i * 2 * Math.PI * 440 / hz) * .5;
      const output = new Float32Array(Math.round(length / rate));
      let written = 0;
      function collect(sample) {
        if (!sample) return;
        try {
          assert.ok(Math.abs(sample.timestamp - .25 - written / hz) < 1e-6);
          sample.copyTo(output.subarray(written), { format: 'f32-planar', planeIndex: 0 });
          written += sample.numberOfFrames;
        } finally { sample.close(); }
      }
      for (let start = 0; start < data.length; start += 2048) collect(process(data.subarray(start, start + 2048)));
      collect(process());
      assert.equal(written, output.length);
      if (length > hz) {
        const center = output.slice(Math.floor(written / 4), Math.floor(written * .75));
        let count = 0;
        for (let i = 1; i < center.length; i++) if (center[i - 1] < 0 && center[i] >= 0) count++;
        assert.ok(Math.abs(count * hz / center.length - 440) < 4);
      }
    }
  }
});

test('save dialog, random access writes and cancellation protect the original and prior destination', async t => {
  const root = path.resolve(__dirname, '../../../.local-archive');
  fs.mkdirSync(root, { recursive: true });
  const directory = fs.mkdtempSync(path.join(root, 'video-output-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const source = path.join(directory, 'demo.mp4');
  const target = path.join(directory, 'copy.mp4');
  const link = path.join(directory, 'link.mp4');
  fs.writeFileSync(source, 'original');
  fs.linkSync(source, link);
  fs.writeFileSync(target, 'old');
  let destination = null, options;
  const output = createSpeedOutput({
    dialog: { showSaveDialog: async (_, config) => { options = config; return { filePath: destination }; } },
    getWindow: () => null, getItem: id => ['video', 'audio'].includes(id) && { source, name: 'demo.mp4', kind: id }
  });
  for (const args of [['video', 1, 'exe'], ['audio', 1, 'mp4'], ['video', 1, 'weba'], ['video', 0, 'mov'], ['unknown', 1, 'mp4']])
    await assert.rejects(output.begin(...args));
  for (const ext of ['mp4', 'webm', 'mov', 'mkv']) {
    assert.equal(await output.begin('video', 1.5, ext), null);
    assert.equal(options.defaultPath, 'demo 1.5x.' + ext);
    assert.deepEqual(options.filters[0].extensions, [ext]);
  }
  destination = source;
  await assert.rejects(output.begin('video', 1, 'mp4'), /原文件/);
  destination = link;
  await assert.rejects(output.begin('video', 1, 'mp4'), /原文件/);
  destination = target;
  await assert.rejects(output.begin('video', 1, 'mov'), /扩展名/);
  const token = await output.begin('video', 3, 'mp4');
  const bytes = Uint8Array.of(1, 2, 3).buffer;
  await assert.rejects(output.begin('video', 1, 'mp4'));
  await assert.rejects(output.append('unrelated', bytes));
  for (const offset of [-1, .5, NaN, Number.MAX_SAFE_INTEGER]) await assert.rejects(output.append(token, bytes, offset));
  await output.append(token, bytes);
  await output.finish(token, false);
  assert.equal(fs.readFileSync(target, 'utf8'), 'old');
  const next = await output.begin('video', 2, 'mp4');
  await assert.rejects(output.append(token, bytes));
  await output.append(next, bytes, 3);
  await output.append(next, bytes, 0);
  await output.append(next, Uint8Array.of(9).buffer, 1);
  let calls = 0;
  const rename = fs.promises.rename;
  const lock = t.mock.method(fs.promises, 'rename', (from, to) => {
    if (++calls === 1) throw Object.assign(new Error('Busy'), { code: 'EPERM' });
    return rename(from, to);
  });
  assert.equal(await output.finish(next, true), true);
  assert.equal(calls, 2);
  lock.mock.restore();
  assert.deepEqual([...fs.readFileSync(target)], [1, 9, 3, 1, 2, 3]);
  assert.equal(fs.readFileSync(source, 'utf8'), 'original');
  assert.ok(!fs.readdirSync(directory).some(name => name.endsWith('.partial')));
});
