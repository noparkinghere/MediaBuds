const assert = require('node:assert/strict');
const path = require('node:path');
const { BrowserWindow, screen } = require('electron');
const { mediaPathsFromArgs } = require('./external-open');
const { centeredBounds, windowArea, fitVideoBounds } = require('./video-window');

const run = (win, expr) => win.webContents.executeJavaScript(expr, true);
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const video = 'document.querySelector("#video")';
const read = win => run(win, '(() => {const v=' + video + ';return {width:v.videoWidth,height:v.videoHeight,' +
  'fit:getComputedStyle(v).objectFit, zoom:v.style.transform, viewport:[v.offsetWidth,v.offsetHeight]}})()');

function checkWorkArea(bounds) {
  const area = screen.getDisplayMatching(bounds).workArea;
  assert.ok(bounds.x >= area.x && bounds.y >= area.y &&
    bounds.x + bounds.width <= area.x + area.width && bounds.y + bounds.height <= area.y + area.height,
    'Window extends beyond the desktop work area ' + JSON.stringify({ bounds, area }));
}

// Sample the displayed pixels, including all four edges. Comparing only the DOM
// rectangle cannot tell a letterboxed frame from one cropped to the same box.
async function checkPixels(win, waitFor) {
  await waitFor(win, 'document.body.classList.contains("video-controls-hidden")', 'Controls did not fade');
  await win.webContents.capturePage(undefined, { stayHidden: true });
  await delay(260);
  const frame = await read(win);
  const shot = await win.webContents.capturePage(undefined, { stayHidden: true });
  const { width, height } = shot.getSize();
  const data = shot.toBitmap();
  assert.equal(data.length, width * height * 4);
  const scale = Math.min(width / frame.width, height / frame.height);
  const points = [0.025, 0.05, 0.17, 0.3, 0.5, 0.7, 0.83, 0.95, 0.975];
  const reference = await run(win, '(' + ((positions) => {
    const v = document.querySelector('#video');
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 200;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(v, 0, 0, 200, 200);
    return positions.flatMap(y => positions.map(x => [...ctx.getImageData(x * 200, y * 200, 1, 1).data]));
  }).toString() + ')(' + JSON.stringify(points) + ')');
  const distances = [];
  for (const y of points) for (const x of points) {
    const col = Math.floor(width / 2 + (x - .5) * scale * frame.width);
    const row = Math.floor(height / 2 + (y - .5) * scale * frame.height);
    const offset = 4 * (row * width + col);
    const rgb = reference[distances.length];
    distances.push([0, 1, 2].reduce((sum, i) => sum + Math.abs(data[offset + 2 - i] - rgb[i]), 0) / 3);
  }
  const mean = distances.reduce((a, b) => a + b, 0) / distances.length;
  assert.ok(mean < 22, 'Video edges differ from the source. Mean RGB error ' + mean.toFixed(1));
}

module.exports = async function checkVideoFit({
  window: first, firstPath, waitFor, waitForView, pressVideoKey, recordVideo, openInExistingInstance, app
}) {
  let [, secondPath] = mediaPathsFromArgs(process.argv.slice(1));
  if (!firstPath) {
    // The regular suite uses generated files. --fit-pair can exercise two real
    // input videos without writing next to them or touching the user's library.
    const folder = process.env.MEDIABUDS_SMOKE_OPEN_DATA;
    firstPath = path.join(folder, 'portrait.webm');
    secondPath = path.join(folder, 'landscape.webm');
    await Promise.all([
      recordVideo(first, firstPath, 720, 1280, true),
      recordVideo(first, secondPath, 1280, 720, true)
    ]);
    await openInExistingInstance(app, firstPath, secondPath);
  }
  const wait = (expr, message) => waitFor(first, expr, message);
  const key = code => pressVideoKey(first, code, '', code.startsWith('Arrow'));
  const mode = () => run(first, 'document.querySelector("#video-mode").click()');
  const checkSize = async (win, portrait) => {
    const bounds = win.getBounds();
    const display = screen.getDisplayMatching(bounds);
    const content = win.getContentBounds();
    // Native resize and Chromium's layout do not finish in the same tick.
    await waitFor(win, 'Math.abs(innerWidth-' + content.width + ')<=2 && Math.abs(innerHeight-' + content.height + ')<=2',
      'Video viewport did not finish resizing');
    const frame = await read(win);
    assert.equal(frame.height > frame.width, portrait);
    assert.equal(frame.fit, 'contain');
    assert.equal(frame.zoom, '');
    const target = fitVideoBounds(display, bounds, frame);
    checkWorkArea(bounds);
    // The native window and Chromium round each edge independently.
    const tolerance = display.scaleFactor === 1 ? 0 : 2;
    assert.ok(Math.abs(bounds.width - target.width) <= tolerance && Math.abs(bounds.height - target.height) <= tolerance,
      'Wrong fitted dimensions ' + JSON.stringify({ bounds, target }));
    const overflow = await run(win, 'Array.from(document.querySelectorAll("#video-view .av-controls :is(button, input, select), .window-controls button, #video-mode"))' +
      '.filter(item => { const rect=item.getBoundingClientRect(); return rect.width && (rect.right>innerWidth+1 || rect.left< -1 || rect.top< -1 || rect.bottom>innerHeight+1); })' +
      '.map(item => item.title || item.id || item.tagName)');
    assert.deepEqual(overflow, [], 'Some video controls fall outside the window');
    const state = { frame, target, content, bounds };
    assert.ok(Math.abs(frame.viewport[0] - content.width) <= tolerance && Math.abs(frame.viewport[1] - content.height) <= tolerance,
      'Viewport does not fill the native content area ' + JSON.stringify(state));
    return bounds;
  };
  await waitForView(first, firstPath, 'video');
  await run(first, video + '.pause()');
  await wait(() => BrowserWindow.getAllWindows().length === 2, 'Expected independent clip windows');
  const second = BrowserWindow.getAllWindows().find(win => win !== first);
  await waitForView(second, secondPath, 'video');
  await run(second, video + '.pause()');
  for (const win of [first, second]) {
    await run(win, video + '.currentTime=Math.min(2.5,' + video + '.duration/3)');
    await waitFor(win, '!' + video + '.seeking && ' + video + '.readyState>=2', 'Seek did not finish');
  }
  const portrait = await checkSize(first, true);
  const landscape = await checkSize(second, false);
  const display = screen.getDisplayMatching(portrait);
  console.log('Fitted video windows', JSON.stringify({ portrait, landscape, workArea: display.workArea, scale: display.scaleFactor }));
  await Promise.all([checkPixels(first, waitFor), checkPixels(second, waitFor)]);
  await run(first, "i18n.select('en')");
  await checkSize(first, true);
  await run(first, "i18n.select('zh-CN')");
  const area = windowArea(display);
  const manual = centeredBounds(area, area, { width: 700, height: 480 });
  first.setBounds(manual);
  await wait('Math.abs(innerWidth-' + manual.width + ')<=2 && Math.abs(innerHeight-' + manual.height + ')<=2',
    'Custom resize did not hold');
  await checkPixels(first, waitFor);
  await key('KeyR');
  await wait(() => Math.abs(first.getSize()[0] - portrait.width) <= 2, 'Reset did not fit the portrait again');
  await checkSize(first, true);
  assert.deepEqual(second.getBounds(), landscape);
  await mode();
  await wait('!document.body.classList.contains("media-focus")', 'Unable to return to the library');
  await wait(() => Math.abs(first.getSize()[0] - Math.min(area.width, 1240)) <= 2, 'Library size was not restored');
  await wait('Math.abs(innerWidth-' + first.getContentBounds().width + ')<=2', 'Library viewport did not resize');
  const library = first.getBounds();
  const originalWidth = await run(first, 'innerWidth');
  checkWorkArea(library);
  await mode();
  await wait(() => Math.abs(first.getSize()[0] - portrait.width) <= 2 && Math.abs(first.getSize()[1] - portrait.height) <= 2, 'Re-entering compact mode did not fit the video');
  await checkSize(first, true);
  await key('KeyF');
  await wait('!!document.fullscreenElement', 'Fullscreen failed');
  assert.equal((await read(first)).fit, 'contain');
  await key('ArrowRight');
  await waitForView(first, secondPath, 'video');
  assert.ok(await run(first, '!!document.fullscreenElement'));
  await key('KeyF');
  await wait('!document.fullscreenElement', 'Fullscreen did not exit');
  await wait(() => Math.abs(first.getSize()[0] - landscape.width) <= 2, 'Wrong size after exiting fullscreen');
  await checkSize(first, false);
  await key('ArrowLeft');
  await waitForView(first, firstPath, 'video');
  await checkSize(first, true);
  await mode();
  await wait('!document.body.classList.contains("media-focus") && innerWidth===' + originalWidth, 'Main window did not return');
  assert.deepEqual(first.getBounds(), library);
  console.log('Full video frame verified: edge pixels, resize, reset, independent players, fullscreen, next/previous and library');
};
