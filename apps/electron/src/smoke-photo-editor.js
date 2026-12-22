const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { nativeImage } = require('electron');

// Exercise the actual renderer, pointer capture, encoder and native save bridge
// with the isolated smoke profile (there are no system file or clipboard dialogs).
module.exports = async function checkPhotoEditor({ app, win, firstPath, waitFor, openWhileEditing }) {
  const { webContents } = win;
  const run = script => webContents.executeJavaScript(script, true);
  const click = selector => run('document.querySelector(' + JSON.stringify(selector) + ').click()');
  const tab = name => click('#edit-tab-' + name);
  const tool = name => click('[data-mark-tool=' + name + ']');
  const key = (code, ctrlKey = true, shiftKey = false) => run(
    'document.activeElement.dispatchEvent(new KeyboardEvent("keydown",' +
    JSON.stringify({ code, ctrlKey, shiftKey, bubbles: true, cancelable: true }) + '))');
  const set = (name, value, event = 'change') => run('(() => { const input = document.querySelector(".picture-editor [name='
    + name + ']"); input.value = ' + JSON.stringify(value) + '; input.dispatchEvent(new Event("' + event + '")); })()');
  const wait = (expr, message) => waitFor(win, expr, message);
  const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
  async function capture(name) {
    const dir = process.env.MEDIABUDS_CAPTURE_DIR;
    if (!dir) return;
    await fs.mkdir(dir, { recursive: true });
    await delay(350);
    const page = await webContents.capturePage(undefined, { stayHidden: true });
    await fs.writeFile(path.join(dir, 'edit-' + name + '.png'), page.toPNG());
  }
  async function stroke(x, y, x2 = x, y2 = y) {
    webContents.focus();
    const rect = await run('document.querySelector(".editor-stage").getBoundingClientRect().toJSON()');
    const send = (type, fx, fy) => webContents.sendInputEvent({
      type, x: Math.round(rect.x + rect.width * fx), y: Math.round(rect.y + rect.height * fy),
      button: 'left', clickCount: 1, modifiers: type === 'mouseMove' ? ['leftbuttondown'] : []
    });
    send('mouseDown', x, y);
    await delay(40);
    if (x2 !== x || y2 !== y) {
      send('mouseMove', x2, y2);
      await delay(40);
    }
    send('mouseUp', x2, y2);
    await delay(40);
  }
  const colorAt = (x, y) => run('(() => {const c=document.querySelector(".mark-overlay");' +
    'return [...c.getContext("2d").getImageData(c.width*' + x + ',c.height*' + y + ',1,1).data]})()');
  const original = await fs.readFile(firstPath);
  const red = [239, 54, 79, 255];
  const blue = [34, 133, 255, 255];
  await key('KeyE');
  await wait('document.querySelector(".picture-editor[open]")?.dataset.section==="marks"', 'Ctrl+E did not open annotations');
  await tool('rect');
  await click('[name=mark-filled]');
  await stroke(.20, .20, .50, .50);
  assert.deepEqual(await colorAt(.25, .25), red);
  await tool('select');
  await stroke(.30, .30, .42, .42);
  assert.equal((await colorAt(.25, .25))[3], 0);
  await click('.mark-colors button:nth-child(5)');
  assert.deepEqual(await colorAt(.45, .45), blue);
  await key('KeyZ');
  assert.deepEqual(await colorAt(.45, .45), red);
  await key('KeyY');
  assert.deepEqual(await colorAt(.45, .45), blue);
  await stroke(.45, .45);
  await key('Delete', false);
  assert.equal((await colorAt(.45, .45))[3], 0);
  await key('KeyZ');
  assert.deepEqual(await colorAt(.45, .45), blue);
  for (const [index, shape] of ['pen', 'highlight', 'arrow', 'line', 'ellipse'].entries()) {
    await tool(shape);
    const y = .08 + index * .035;
    await stroke(.08, y, .60, y + .015);
    assert.ok((await colorAt(.34, y + .007))[3] > 0, shape + ' did not render');
  }
  await tool('number');
  await stroke(.74, .22);
  await stroke(.74, .44);
  await tool('text');
  await stroke(.12, .70);
  await set('mark-text', 'MediaBuds\n图片标注', 'input');
  await set('mark-text', 'MediaBuds\n图片标注');
  await capture('marks');
  await click('.picture-editor .tool-close');
  await wait('!!document.querySelector(".discard-editor[open]")', 'Missing unsaved edits warning');
  await click('.discard-editor footer button');
  await openWhileEditing();
  assert.deepEqual(await colorAt(.45, .45), blue);
  assert.equal(await run('document.querySelector(".mark-text").value'), 'MediaBuds\n图片标注');
  await tab('crop');
  await stroke(.1, .1, .9, .9);
  const ratio = await run('document.querySelector("[name=w]").value/document.querySelector("#photo").naturalWidth');
  assert.ok(Math.abs(ratio - .8) < .02, 'Unexpected crop ratio ' + ratio);
  await set('ratio', 1);
  await set('w', 400);
  await set('x', 350);
  await set('y', 350);
  await tab('adjust');
  await set('saturation', 0);
  await tab('export');
  await set('width', 97);
  await capture('export');
  const output = ext => path.join(app.getPath('userData'), 'output.' + ext);
  for (const extension of ['png', 'jpg', 'webp', 'bmp']) {
    await set('format', extension);
    await key('KeyS');
    await wait('document.querySelector(".picture-editor .tool-status").textContent==="已保存副本"', 'Could not export ' + extension);
    const bytes = await fs.readFile(output(extension));
    if (extension === 'bmp') {
      assert.equal(bytes.toString('ascii', 0, 2), 'BM');
      assert.equal(bytes.readUInt32LE(18), 97);
      assert.equal(bytes.readUInt32LE(22), 97);
      const center = 54 + 48 * 292 + 48 * 3;
      assert.deepEqual([...bytes.subarray(center, center + 3)], [255, 133, 34]);
    } else if (extension === 'webp') {
      assert.equal(bytes.toString('ascii', 8, 12), 'WEBP');
    } else {
      const image = nativeImage.createFromBuffer(bytes);
      assert.deepEqual(image.getSize(), { width: 97, height: 97 });
      const center = [...image.crop({ x: 48, y: 48, width: 1, height: 1 }).toBitmap()];
      assert.ok(center.every((c, i) => Math.abs(c - [255, 133, 34, 255][i]) < 5), 'Wrong exported color ' + center);
    }
  }
  assert.deepEqual(await fs.readFile(firstPath), original);
  await click('.picture-editor .tool-close');
  await wait('!document.querySelector(".picture-editor")', 'Saved editor did not close');
  await run("i18n.select('en')");
  await key('KeyS', true, true);
  await wait('document.querySelector(".picture-editor[open]")?.dataset.section==="export"', 'Ctrl+Shift+S did not open export');
  for (const name of ['export', 'adjust', 'crop', 'marks']) {
    await tab(name);
    assert.doesNotMatch(await run('document.querySelector(".picture-editor").innerText'), /[\u4e00-\u9fff]/);
  }
  await tool('text');
  await set('mark-text', 'Text', 'input');
  await capture('english');
  const bounds = win.getBounds();
  win.setSize(390, 740);
  await wait('innerWidth<=400', 'Editor did not adapt to portrait layout');
  await capture('portrait');
  const layout = await run('(() => { const dialog = document.querySelector(".picture-editor");' +
    'return [dialog.scrollWidth - dialog.clientWidth, document.querySelector(".editor-stage").clientHeight,' +
    'document.querySelector(".editor-sidebar").clientHeight, dialog.innerText]; })()');
  assert.ok(layout[0] <= 1 && layout[1] > 100 && layout[2] > 100, JSON.stringify(layout));
  assert.doesNotMatch(layout[3], /[\u4e00-\u9fff]/);
  win.setBounds(bounds);
  win.close();
  await wait('!!document.querySelector(".discard-editor[open]")', 'Window close lost an unsaved edit');
  await click('.discard-editor footer button');
  await click('.picture-editor .tool-close');
  await click('.discard-editor[open] footer button:nth-of-type(2)');
  await wait('!document.querySelector(".picture-editor")', 'Discard did not return to the image');
  await run("i18n.select('zh-CN')");
  console.log('Image edits verified: drawing, text, move, undo, crop, color, PNG/JPEG/WebP/BMP, concurrent open and close protection');
};
