const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { mediaPathsFromArgs } = require('../src/external-open');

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
