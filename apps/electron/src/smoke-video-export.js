const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

module.exports = async function verifyVideoExport(window, file, waitFor, { tone = false } = {}) {
  window.webContents.on('console-message', details => {
    if (details.message?.includes('Video export failed')) console.error(details.message);
  });
  const directory = path.dirname(process.env.MEDIABUDS_SMOKE_OPEN_SECOND);
  const run = js => window.webContents.executeJavaScript(js);
  const screenshot = async name => {
    if (!process.env.MEDIABUDS_CAPTURE_DIR) return;
    fs.mkdirSync(process.env.MEDIABUDS_CAPTURE_DIR, { recursive: true });
    await new Promise(resolve => setTimeout(resolve, 150));
    fs.writeFileSync(path.join(process.env.MEDIABUDS_CAPTURE_DIR, name + '.png'), (await window.webContents.capturePage()).toPNG());
  };
  const original = await run(`(() => {
    const video = document.querySelector('#video');
    video.pause();
    video.dispatchEvent(new PointerEvent('pointermove', { bubbles: true }));
    const save = document.querySelector('#video-view [data-action="export-speed"]');
    if (!save.querySelector('svg') || save.textContent.trim() || save.hidden || save.disabled)
      throw new Error('Missing save video icon');
    for (const [lang, title] of [['en', 'Save video'], ['zh-CN', '保存视频']]) {
      i18n.select(lang);
      if (save.title !== title || save.getAttribute('aria-label') !== title) throw new Error('Incorrect save tooltip');
    }
    return { width: video.videoWidth, height: video.videoHeight, duration: video.duration };
  })()`);
  await screenshot('video-save-icon');
  for (const [extension, rate] of [['cancel', 1.25], ['stop', 1.5], ['mp4', 2], ['mov', 1], ['mkv', .5], ['webm', 3]]) {
    await run(`(() => {
      const speed = document.querySelector('#video-view [data-input="speed"]');
      speed.value = '${rate}';
      speed.dispatchEvent(new Event('change'));
      document.querySelector('#toast').textContent = '';
      document.querySelector('#video-view [data-action="export-speed"]').click();
    })()`);
    await waitFor(window, '!document.querySelector("#save-video").hidden || document.querySelector("#toast").textContent', '未显示视频格式');
    const choices = await run(`(() => {
      if (!document.querySelector('#speed-export').open) throw new Error(document.querySelector('#toast').textContent);
      if (document.querySelector('#video-export-rate').textContent !== '${rate}×') throw new Error('Incorrect rate');
      return [...document.querySelector('#video-export-format').options].map(option => option.value);
    })()`);
    assert.equal(choices[0], 'mp4', 'MP4 should be selected by default');
    if (extension === 'cancel') {
      await screenshot('video-save-dialog');
      await run('document.querySelector("#cancel-speed-export").click()');
      await waitFor(window, '!document.querySelector("#speed-export").open', '无法取消保存');
      continue;
    }
    if (extension === 'stop') {
      await run(`(() => {
        const progress = document.querySelector('#speed-export-progress');
        const observer = new MutationObserver(() => {
          if (!progress.hasAttribute('value')) return;
          observer.disconnect();
          document.querySelector('#cancel-speed-export').click();
        });
        observer.observe(progress, { attributes: true, attributeFilter: ['value'] });
        document.querySelector('#save-video').click();
      })()`);
      await waitFor(window, '!document.querySelector("#speed-export").open', '无法停止视频保存');
      assert.ok(!fs.existsSync(path.join(directory, path.parse(file).name + ' 1.5x.mp4')));
      assert.equal(await run('document.querySelector("#toast").textContent'), '');
      continue;
    }
    assert.ok(choices.includes(extension), `${extension} missing from ${choices}`);
    await run(`document.querySelector('#video-export-format').value = '${extension}'; document.querySelector('#save-video').click()`);
    await waitFor(window, '!document.querySelector("#speed-export").open', '视频保存超时', 600);
    const name = path.join(directory, path.parse(file).name + ' ' + rate + 'x.' + extension);
    assert.ok(fs.existsSync(name), extension + ' ' + await run('document.querySelector("#toast").textContent'));
    const fd = fs.openSync(name, 'r');
    const header = Buffer.alloc(128);
    try { fs.readSync(fd, header); } finally { fs.closeSync(fd); }
    if (extension === 'mp4' || extension === 'mov') {
      assert.equal(header.toString('ascii', 4, 8), 'ftyp');
      assert.equal(header.toString('ascii', 8, 12) === 'qt  ', extension === 'mov');
    } else {
      assert.equal(header.readUInt32BE(), 0x1a45dfa3);
      assert.ok(header.includes(extension === 'mkv' ? 'matroska' : 'webm'));
    }
    if (fs.statSync(name).size < 1024 * 1024) {
      const data = fs.readFileSync(name).toString('base64');
      const decoded = await run(`(async () => {
        const bytes = Uint8Array.from(atob('${data}'), byte => byte.charCodeAt(0));
        if (${tone}) {
          const context = new AudioContext({ sampleRate: 48000 });
          try {
            const audio = await context.decodeAudioData(bytes.buffer.slice(0));
            const data = audio.getChannelData(0);
            let crossings = 0;
            for (let i = Math.floor(data.length / 4); i < 3 * data.length / 4; i++)
              if (data[i - 1] < 0 && data[i] >= 0) crossings++;
            const frequency = crossings * 2 / audio.duration;
            if (Math.abs(frequency - 440) > 8 || Math.abs(audio.duration - 4.4 / ${rate}) > .4)
              throw new Error('Audio timing or pitch changed in ${extension}: ' + audio.duration + 's ' + frequency + ' Hz');
          } finally { await context.close(); }
        }
        const video = document.createElement('video');
        const address = URL.createObjectURL(new Blob([bytes]));
        try {
          return await new Promise((resolve, reject) => {
            video.onloadeddata = () => resolve([video.videoWidth, video.videoHeight, video.duration]);
            video.onerror = () => reject(new Error(video.error.message));
            video.src = address;
            setTimeout(() => reject(new Error('Video decode timed out')), 4000);
          });
        } finally { URL.revokeObjectURL(address); }
      })()`);
      // H.264 needs even coded dimensions. An odd side can be padded by one pixel.
      for (const [index, side] of [original.width, original.height].entries())
        assert.ok(decoded[index] === side || decoded[index] === side + side % 2, String(decoded));
      if (Number.isFinite(original.duration)) assert.ok(Math.abs(decoded[2] - original.duration / rate) < .35, String(decoded));
    }
    console.log(`保存视频 ${extension} ${rate}× 通过`);
  }
  assert.ok(!fs.readdirSync(directory).some(name => name.endsWith('.partial')));
  await run(`(() => {
    const speed = document.querySelector('#video-view [data-input="speed"]');
    speed.value = '1';
    speed.dispatchEvent(new Event('change'));
  })()`);
};
