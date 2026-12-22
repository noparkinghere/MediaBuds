const assert = require('node:assert/strict');
const { BrowserWindow, nativeImage } = require('electron');
const path = require('node:path');
const fs = require('node:fs/promises');

const run = (win, expr) => win.webContents.executeJavaScript(expr, true);
const players = () => BrowserWindow.getAllWindows().filter(win => !win.isDestroyed());
const media = 'document.querySelector("#video")';
const idle = '!document.querySelector("#video").hasAttribute("aria-busy") && !document.querySelector("#video").seeking';
const key = (win, code, options = {}) => run(win, 'document.body.dispatchEvent(new KeyboardEvent("keydown",' +
  JSON.stringify({ code, key: code, bubbles: true, cancelable: true, ...options }) + '))');

async function capture(win, name) {
  const dir = process.env.MEDIABUDS_CAPTURE_DIR;
  if (!dir) return;
  await fs.mkdir(dir, { recursive: true });
  // A hidden peer may only start painting once capturePage has been requested.
  if (!win.isVisible()) await win.webContents.capturePage(undefined, { stayHidden: true });
  await new Promise(resolve => setTimeout(resolve, 250));
  const page = await win.webContents.capturePage(undefined, { stayHidden: true });
  await fs.writeFile(path.join(dir, 'video-' + name + '.png'), page.toPNG());
}

async function checkFrames(app, win, waitFor) {
  const exec = expr => run(win, expr);
  const wait = (expr, message) => waitFor(win, expr, message);
  const read = () => exec('(() => {const v = document.querySelector("#video");' +
    'const frame = document.querySelector(".video-step-frame") || v;' +
    'const ctx = document.createElement("canvas").getContext("2d");ctx.drawImage(frame,0,0,1,1);' +
    'return [v.currentTime,ctx.getImageData(0,0,1,1).data[0],v.paused]})()');
  const seek = async time => {
    await exec(media + '.pause();' + media + '.currentTime=' + time);
    await wait(idle, 'Seek did not finish');
  };
  const check = async (pts, brightness) => {
    await wait(idle, 'Still waiting for the decoder');
    const [time, value, paused] = await read();
    const description = 'Expected ' + pts + 's, gray ' + brightness + '. Got ' + time + 's, gray ' + value;
    assert.ok(paused && Math.abs(time - pts) < .0001 && Math.abs(value - brightness) <= 4, description);
  };
  const step = async (direction, pts, value) => {
    assert.equal(await key(win, direction, { altKey: true }), false);
    await check(pts, value);
  };

  // Genuine Alt key input must reach the renderer without navigating history.
  win.webContents.focus();
  for (const type of ['keyDown', 'keyUp'])
    win.webContents.sendInputEvent({ type, keyCode: 'Right', modifiers: ['alt'] });
  await wait(media + '.paused && ' + idle, 'Alt+Right did not pause the active video');
  await seek(6);
  await exec('document.querySelector("#video-view [data-action=play]").focus()');
  for (const type of ['keyDown', 'keyUp']) win.webContents.sendInputEvent({ type, keyCode: 'Left' });
  await wait(media + '.currentTime < 2 && ' + idle, 'Five-second rewind did not work with the play button focused');
  assert.ok(Math.abs(await exec(media + '.currentTime') - 1) < .001);
  for (const type of ['keyDown', 'keyUp']) win.webContents.sendInputEvent({ type, keyCode: 'Right' });
  await wait(media + '.currentTime > 5 && ' + idle, 'Five-second seek did not work with the play button focused');
  assert.ok(Math.abs(await exec(media + '.currentTime') - 6) < .001);
  await seek(0);
  await check(0, 19);
  await step('ArrowLeft', 0, 19);
  // The four shades repeat at uneven presentation intervals. Sampling a pixel
  // catches decoders that report the requested time but still show an older frame.
  await step('ArrowRight', 2 / 60, 56);
  await step('ArrowRight', 3 / 60, 74);
  await step('ArrowRight', 10 / 60, 205);
  await step('ArrowRight', 12 / 60, 19);
  await exec('document.querySelector(".video-viewport").dispatchEvent(new MouseEvent("contextmenu",' +
    '{bubbles:true,cancelable:true,clientX:390,clientY:200}))');
  const labels = await exec('(() => {const items = [...document.querySelectorAll("#item-menu button")];' +
    'const names=items.map(b=>b.firstChild.textContent);items[names.indexOf("保存当前画面")].click();return names})()');
  for (const label of ['在新窗口打开', '上一帧', '下一帧']) assert.ok(labels.includes(label));
  await wait('document.querySelector("#toast").textContent === "已保存副本"', 'Still image export failed');
  const image = nativeImage.createFromPath(path.join(app.getPath('userData'), 'output.png'));
  assert.deepEqual(image.getSize(), { width: 64, height: 36 });
  assert.ok(Math.abs(image.toBitmap()[0] - 19) <= 4, 'Saved frame differs from the display');
  await step('ArrowLeft', 10 / 60, 205);
  await step('ArrowLeft', 3 / 60, 74);
  await exec('for(const code of ["ArrowLeft","ArrowRight","ArrowRight","ArrowRight"]) ' +
    'document.body.dispatchEvent(new KeyboardEvent("keydown",{code,altKey:true,bubbles:true,cancelable:true}))');
  await check(12 / 60, 19);
  await key(win, 'ArrowRight', { altKey: true, repeat: true });
  await check(12 / 60, 19);
  assert.ok(await key(win, 'ArrowRight', { altKey: true, shiftKey: true }));
  await check(12 / 60, 19);
  await key(win, 'Space');
  await wait('!' + media + '.paused && !document.querySelector(".video-step-frame")', 'Space did not resume normally');
  await seek(12.82);
  for (let i = 0; i < 5; i++) {
    await key(win, 'ArrowRight', { altKey: true });
    await wait(idle, 'End step did not finish');
  }
  await check(778 / 60, 205);
  await step('ArrowRight', 778 / 60, 205);
  await step('ArrowLeft', 771 / 60, 74);
  await exec('document.body.dispatchEvent(new KeyboardEvent("keydown",{code:"ArrowLeft",altKey:true,bubbles:true}));' +
    'document.querySelector("#video").currentTime=4');
  await wait(idle, 'Manual seek did not supersede a pending step');
  assert.ok(Math.abs(await exec(media + '.currentTime') - 4) < .001);
  await key(win, 'KeyH');
  assert.ok(await exec('document.querySelector("#video-help[open]").innerText.includes("Alt + ← / →")'));
  await capture(win, 'help');
  await exec("i18n.select('en')");
  await wait('document.querySelector("#video-help").innerText.includes("step one frame")', 'Missing English frame shortcut');
  await capture(win, 'help-en');
  await exec("i18n.select('zh-CN')");
  await key(win, 'KeyH');
  console.log('Video seeks verified: five seconds, Alt+arrows, VFR pixels, saved still, repeat, endpoints, resume and cancellation');
}

module.exports = async function checkVideoWindows({ app, window: first, firstPath, waitFor, waitForView, openInExistingInstance }) {
  const dir = path.dirname(firstPath);
  const secondPath = path.join(dir, '批量视频 2.mp4');
  const thirdPath = path.join(dir, 'explorer 3.mp4');
  const fourthPath = path.join(dir, 'single 4.mp4');
  const count = (n, message) => waitFor(first, () => players().length === n, message);
  await waitForView(first, firstPath, 'video');
  await count(2, 'Batch open did not start two videos');
  const second = players().find(win => win !== first);
  await waitForView(second, secondPath, 'video');
  assert.notDeepEqual(first.getPosition(), second.getPosition());
  assert.ok(await run(first, 'videoPreferences.get().multiWindow'));
  assert.equal(await run(second, 'document.title'), path.basename(secondPath) + ' · MediaBuds');
  await fs.copyFile(firstPath, thirdPath);
  await fs.copyFile(firstPath, fourthPath);
  first.showInactive();
  first.minimize();
  await waitFor(first, () => first.isMinimized(), 'Video could not minimize');
  await openInExistingInstance(app, thirdPath);
  await count(3, 'Opening a video in Explorer replaced an existing video');
  const third = players().find(win => win !== first && win !== second);
  await waitForView(third, thirdPath, 'video');
  assert.ok(first.isMinimized(), 'A new video restored the minimized player');
  first.restore();
  for (const win of [first, second, third]) {
    assert.equal(await run(win, media + '.paused'), false);
  }
  third.close();
  await count(2, 'Closing the third video closed another window');
  const oldTime = await run(second, media + '.currentTime');
  await run(first, media + '.volume=0.3');
  await checkFrames(app, first, waitFor);
  assert.ok(await run(second, media + '.volume===1 && !' + media + '.paused && ' + media + '.currentTime>' + oldTime));
  await run(second, 'document.querySelector(".media-item").dispatchEvent(new MouseEvent("click",{ctrlKey:true,bubbles:true}))');
  await count(3, 'Ctrl+click failed to launch a video');
  const extra = players().find(win => win !== first && win !== second);
  await waitFor(extra, media + '.currentTime>0', 'Ctrl+click window did not play');
  extra.close();
  await count(2, 'Extra video did not close');
  await run(second, 'document.querySelector("#video-mode").click();document.querySelector("#settings-toggle").click();' +
    'document.querySelector("[data-page=playback]").click()');
  await waitFor(second, 'document.querySelector("#video-multi-window:checked")?.offsetWidth > 0', 'Missing setting');
  await capture(second, 'settings');
  await run(second, "i18n.select('en')");
  await waitFor(second, 'document.querySelector("#video-window-options").innerText.includes("separate windows")', 'Missing English settings');
  await capture(second, 'settings-en');
  await run(second, 'document.querySelector("#video-multi-window").click()');
  await waitFor(first, '!videoPreferences.get().multiWindow', 'Window preference did not propagate');
  assert.equal(players().length, 2);
  await run(second, 'document.querySelector("#settings-close").click()');
  second.close();
  await count(1, 'Another video was closed unexpectedly');
  first.minimize();
  await waitFor(first, () => first.isMinimized(), 'Single video could not minimize');
  await openInExistingInstance(app, fourthPath);
  await waitForView(first, fourthPath, 'video');
  assert.equal(first.isMinimized(), false, 'Reused window should be restored');
  assert.equal(players().length, 1);
  assert.ok(await run(first, '!document.querySelector(".video-step-frame") && !JSON.parse(localStorage.getItem("mediabuds-video")).multiWindow'));
  await run(first, 'document.querySelector("#video-multi-window").click()');
  await openInExistingInstance(app, secondPath);
  await count(2, 'Enabling the setting did not restore multiple windows');
  const last = players().find(win => win !== first);
  await waitForView(last, secondPath, 'video');
  first.close();
  await waitFor(last, () => players().length === 1, 'Closing the first player also closed its peer');
  await openInExistingInstance(app, thirdPath);
  await waitFor(last, () => players().length === 2, 'The remaining video did not handle Explorer opens');
  await waitForView(last, secondPath, 'video');
  await waitForView(players().find(win => win !== last), thirdPath, 'video');
  assert.equal(await run(last, 'mediaBuds.getPlaylists().then(lists=>lists.find(l=>l.id==="default").mediaIds.length)'), 4);
  const burst = ['fast 5.mp4', '快速打开 6.mp4'].map(name => path.join(dir, name));
  for (const file of burst) await fs.copyFile(firstPath, file);
  const existing = players();
  await Promise.all(burst.map(file => openInExistingInstance(app, file)));
  await waitFor(last, () => players().length === 4, 'Consecutive Explorer requests lost a video');
  const names = [];
  for (const win of players().filter(win => !existing.includes(win))) {
    await waitFor(win, media + '.currentTime>0 && !' + media + '.paused', 'A video did not start');
    names.push(await run(win, 'document.querySelector("#track-title").textContent'));
  }
  assert.deepEqual(names.sort(), burst.map(file => path.basename(file)).sort());
  assert.equal(await run(last, 'mediaBuds.getPlaylists().then(lists=>lists.find(l=>l.id==="default").mediaIds.length)'), 6);
  console.log('Video windows verified: batch, concurrent Explorer opens, independent playback, Ctrl+click, setting sync, reuse and handoff');
};
