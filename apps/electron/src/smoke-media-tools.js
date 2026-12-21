const { app, nativeImage, clipboard, ClipboardItem } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

// Opt-in only. Materialize all clipboard data before replacing it. If another app changes
// the clipboard while the test runs, leave its new content alone.
async function checkClipboard(copy, expected) {
  if (process.env.MEDIABUDS_SMOKE_CLIPBOARD !== '1') return;
  const before = await clipboard.read();
  const saved = [];
  for (const item of before) {
    if (!item.types.length) throw new Error('System clipboard is inaccessible. No clipboard content was changed.');
    const values = {};
    for (const type of item.types) values[type] = await item.getType(type);
    saved.push(new ClipboardItem(values));
  }
  let ours;
  try {
    await copy();
    const item = (await clipboard.read()).find(entry => entry.types.includes('image/png'));
    assert.ok(item, 'The OS clipboard is missing image/png');
    const bytes = Buffer.from(await (await item.getType('image/png')).arrayBuffer());
    ours = bytes;
    const bitmap = nativeImage.createFromBuffer(bytes);
    assert.deepEqual(bitmap.getSize(), expected.getSize());
    const actual = bitmap.toBitmap();
    const original = expected.toBitmap();
    assert.equal(actual.length, original.length);
    const { width, height } = expected.getSize();
    const sample = (Math.floor(height / 2) * width + Math.floor(width / 2)) * 4;
    assert.equal(actual[3], original[3], 'Corner transparency changed');
    assert.deepEqual(actual.subarray(sample, sample + 4), original.subarray(sample, sample + 4));
    console.log('Windows clipboard image verified', bitmap.getSize());
  } finally {
    const latest = (await clipboard.read()).find(entry => entry.types.includes('image/png'));
    if (ours && latest && ours.equals(Buffer.from(await (await latest.getType('image/png')).arrayBuffer()))) {
      if (saved.length) await clipboard.write(saved);
      else clipboard.clear();
    }
  }
}

module.exports = ({ run, capture, wait, printToPDF }) => {
  const output = extension => path.join(app.getPath('userData'), 'output.' + extension);
  async function menu(selector, choice) {
    await run("(() => {const node = document.querySelector(" + JSON.stringify(selector) + ");" +
      "node.dispatchEvent(new MouseEvent('contextmenu', { bubbles:true, cancelable:true, clientX:390, clientY:200 }));})()");
    if (choice) await choose(choice);
  }
  const choose = async choice => {
    const labels = await run("(() => {const items = [...document.querySelectorAll('#item-menu:not(.hidden) button')];" +
      "const button = items.find(b => b.firstChild.textContent === " + JSON.stringify(choice) +
      "); if (button && !button.disabled) {button.click();return null} return items.map(b=>b.textContent);})()");
    if (labels) throw new Error('Missing menu option ' + choice + ': ' + labels.join(', '));
  };
  async function music() {
    await run("document.querySelector('#audio').pause()");
    await wait("document.querySelectorAll('#listening-lyrics p').length === 2", 'Main LRC panel missing');
    await wait("document.querySelector('#album-cover').naturalWidth === 512 && " +
      "document.querySelector('#album-artist').textContent.includes('Test Sessions') && " +
      "document.querySelector('.audio-title').textContent === 'Morning Light'", 'Cover or song tags missing');
    await capture('music');
    await run("document.querySelector('#album-open').click()");
    await wait("document.querySelector('.album-art img')?.naturalWidth===512", 'Cover preview missing');
    await run("document.querySelector('.album-art .tool-close').click();document.querySelector('#listen-more').click()");
    await choose('跳到指定时间');
    await run("document.querySelector('.time-tool input').value='1:60';document.querySelector('.time-tool .primary').click()");
    assert.equal(await run("!!document.querySelector('.time-tool[open]')"), true);
    await run("document.querySelector('.time-tool input').value='0:01.25';document.querySelector('.time-tool .primary').click()");
    await wait("Math.abs(document.querySelector('#audio').currentTime-1.25)<0.05", 'Go to time failed');
    await run("document.querySelector('#listening-lyrics p:last-child').click()");
    await wait("document.querySelector('#audio').currentTime > 2.8", 'Timed lyrics did not seek');
    const passed = await run("(" + (() => {
      const find = selector => document.querySelector(selector);
      const media = find('#audio');
      find('#lyrics-earlier').click();
      find('#listening-lyrics p:last-child').click();
      if (Math.abs(media.currentTime - 2.4) > 0.1) return 'Lyric offset';
      find('#lyrics-offset').click();
      media.currentTime = 0.1;
      find('#listen-loop').click();
      media.currentTime = 1.5;
      find('#listen-loop').click();
      if (media.currentTime > 0.2 || !find('#listen-loop').textContent.includes('×')) return 'A–B';
      find('#listen-loop').click();
      find('#listen-mode').value = 'shuffle';
      find('#listen-mode').dispatchEvent(new Event('change'));
      if (find('#music-mode').value !== 'shuffle') return 'Mode';
      find('#music-mode').value = 'sequence';
      find('#music-mode').dispatchEvent(new Event('change'));
      return '';
    }).toString() + ")()");
    if (passed) throw new Error('Music check failed: ' + passed);
    await run("document.querySelector('#listen-sleep').click()");
    await choose('本曲结束停止');
    await wait("document.querySelector('#listen-sleep').getAttribute('aria-pressed')==='true'", 'Sleep timer did not arm');
    await run("document.querySelector('#listen-sleep').click()");
    await choose('取消定时');
    await run("document.querySelector('#listen-eq').click()");
    await wait("document.querySelectorAll('.music-equalizer[open] input').length===5", 'EQ bands missing');
    await capture('equalizer');
    await run("document.querySelector('.music-equalizer .tool-close').click();document.querySelector('#audio').currentTime = 0");
  }

  async function picture(source) {
    const image = nativeImage.createFromPath(source);
    await menu('#photo-viewport');
    await capture('photo-menu');
    await run("document.dispatchEvent(new KeyboardEvent('keydown',{code:'Escape',key:'Escape',bubbles:true,cancelable:true}))");
    await wait("document.querySelector('#item-menu.hidden') && document.body.classList.contains('media-focus')", 'Escape exited picture instead of menu');
    await checkClipboard(async () => {
      await menu('#photo-viewport', '复制图片');
      await wait("document.querySelector('#toast').textContent==='已复制图片'", 'Image copy failed');
    }, image);
    await menu('#photo-viewport', '图片信息');
    await wait("document.querySelector('.media-info[open] dd')?.textContent === 'second.png'", 'Image details missing');
    await wait("document.querySelector('.photo-histogram canvas')?.width === 512", 'Missing sampled histogram');
    await capture('details');
    await run("document.querySelector('.media-info .tool-close').click()");
    // Exercise the print layout without sending a job to a physical printer.
    await run("window.print = () => {}; true");
    try {
      await menu('#photo-viewport', '打印图片');
      assert.equal(await run("document.querySelector('#print-photo')?.width"), image.getSize().width);
      const pdf = await printToPDF();
      assert.equal((pdf.toString('latin1').match(/\/Type\s*\/Page\b/g) || []).length, 1);
      assert.match(pdf.toString('latin1').slice(0, 5), /^%PDF/);
    } finally {
      await run("delete window.print;document.querySelector('#print-photo')?.remove()");
    }
    await menu('#photo-viewport', '旋转、翻转与缩放');
    await choose('水平翻转');
    await wait("document.querySelector('#photo').style.transform.includes('scale(-1, 1)')", 'Flip failed');
    await menu('#photo-viewport', '旋转、翻转与缩放');
    await choose('复位视图');
    await run("document.dispatchEvent(new KeyboardEvent('keydown',{code:'KeyS',ctrlKey:true,bubbles:true,cancelable:true}))");
    await wait("document.querySelector('#toast').textContent==='已保存副本'", 'Ctrl+S failed');
    const saved = nativeImage.createFromPath(output('png'));
    assert.deepEqual(saved.getSize(), image.getSize());
    await menu('#photo-viewport', '裁剪与调整');
    await capture('editor');
    const result = await run("(" + (() => {
      const editor = document.querySelector('.picture-editor');
      function set(name, value) {
        const input = editor.querySelector('[name=' + name + ']');
        input.value = value;
        input.dispatchEvent(new Event('change'));
      }
      set('w', 240); set('h', 160); set('width', 120); set('format', 'jpg');
      const controls = editor.querySelectorAll('footer button');
      controls[0].click();
      if (editor.querySelector('[name=format]').value !== 'png') return 'Undo';
      controls[1].click();
      if (editor.querySelector('[name=height]').value !== '80') return 'Resize';
      controls[4].click();
      return '';
    }).toString() + ")()");
    if (result) throw new Error('Picture editor check failed: ' + result);
    await wait("document.querySelector('.picture-editor .tool-status')?.textContent==='已保存副本'", 'Crop export failed');
    assert.deepEqual(nativeImage.createFromPath(output('jpg')).getSize(), { width: 120, height: 80 });
    await run("document.querySelector('.picture-editor .tool-close').click()");
    await menu('#photo-viewport', '缩略图浏览');
    await wait("document.querySelector('.contact-sheet img')?.naturalWidth>0", 'Thumbnail failed to load');
    await run("document.querySelector('.photo-gallery .tool-close').click()");
    fs.unlinkSync(output('png'));
    console.log('Photo menu, PNG, crop, resize, undo and thumbnails verified');
  }
  async function video() {
    await run("document.querySelector('#toast').textContent=''");
    await menu('.video-viewport', '保存当前画面');
    await wait("document.querySelector('#toast').textContent==='已保存副本'", 'Video snapshot failed');
    assert.equal(nativeImage.createFromPath(output('png')).getSize().width, 160);
  }
  async function compare(source) {
    const pixels = await run("(" + (() => {
      const canvas = document.createElement('canvas');
      canvas.width = 96;
      canvas.height = 48;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#0000ff';
      ctx.fillRect(0, 0, 96, 48);
      ctx.fillStyle = '#ff0000';
      ctx.fillRect(0, 0, 48, 24);
      return canvas.toDataURL().split(',')[1];
    }).toString() + ")()");
    const extra = path.join(path.dirname(source), 'pixel-test.png');
    fs.writeFileSync(extra, Buffer.from(pixels, 'base64'), { flag: 'wx' });
    await run("[...document.querySelectorAll('.media-item')].find(node => node.textContent.includes('second.png')).click()");
    await wait("document.querySelector('#photo').naturalWidth > 0", 'Photo preview unavailable');
    await run("document.querySelector('#photo-tools').click()");
    await choose('导入同目录图片');
    await wait("document.querySelector('#photo-position').textContent.endsWith('/ 2')", 'Folder import failed');
    await menu('#photo-viewport', '并排对比');
    await wait("document.querySelectorAll('.compare-pair img').length===2 && [...document.querySelectorAll('.compare-pair img')].every(i=>i.naturalWidth)", 'Comparison failed');
    await run("document.querySelector('.photo-gallery footer button:nth-of-type(2)').click()");
    assert.deepEqual(await run("[...document.querySelectorAll('.compare-pair img')].map(i=>i.style.transform.includes('scale(1.25)'))"), [true, true]);
    await capture('compare');
    await run("document.querySelector('.photo-gallery footer .primary').click()");
    await wait("document.querySelector('#photo').naturalWidth === 96", 'Open second failed');
    await run("document.querySelector('#photo-rotate').click();document.querySelector('#photo-zoom-in').click();document.querySelector('#toast').textContent=''");
    fs.unlinkSync(output('png'));
    await menu('#photo-viewport', '另存为 PNG');
    await wait("document.querySelector('#toast').textContent==='已保存副本'", 'Rotated copy failed');
    const result = nativeImage.createFromPath(output('png'));
    assert.deepEqual(result.getSize(), { width: 48, height: 96 });
    const bitmap = result.toBitmap();
    assert.deepEqual([...bitmap.subarray(0, 4)], [255, 0, 0, 255]);
    assert.deepEqual([...bitmap.subarray(47 * 4, 48 * 4)], [0, 0, 255, 255]);
    assert.equal(fs.readFileSync(extra).toString('base64'), pixels);
    console.log('Folder import, comparison, synchronized zoom and rotated pixel positions verified');
  }
  return { music, picture, video, compare };
};
