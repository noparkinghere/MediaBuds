const assert = require('node:assert/strict');
const { BrowserWindow } = require('electron');
const path = require('node:path');
const fs = require('node:fs/promises');

module.exports = async function checkPhotoWindows({ app, window: first, firstPath, waitFor, waitForView, openInExistingInstance }) {
  const run = (win, expr) => win.webContents.executeJavaScript(expr, true);
  const players = () => BrowserWindow.getAllWindows().filter(w => !w.isDestroyed());
  const folder = path.dirname(firstPath);
  const secondPath = path.join(folder, '批量打开 2.png');
  const thirdPath = path.join(folder, 'external 3.png');
  const fourthPath = path.join(folder, 'external 4.png');
  const separate = async (count, except, name) => {
    await waitFor(first, () => players().length === count, 'Expected ' + count + ' windows for ' + name);
    const peer = players().find(win => !except.includes(win));
    await waitForView(peer, name, 'image');
    return peer;
  };
  await waitForView(first, firstPath, 'image');
  const second = await separate(2, [first], secondPath);
  assert.notDeepEqual(first.getPosition(), second.getPosition());
  const pose = 'document.querySelector("#photo").style.transform';
  await run(first, 'document.querySelector("#photo-zoom-in").click();document.querySelector("#photo-rotate").click()');
  const before = await run(first, pose);
  assert.match(before, /rotate\(90deg\)/);
  assert.match(await run(second, pose), /rotate\(0deg\)/);
  await run(second, 'document.querySelector("#video-mode").click()');
  await waitFor(second, '!document.body.classList.contains("media-focus") && innerWidth > 860', 'Second window could not expand');
  const bounds = first.getBounds();
  await run(second, 'document.querySelector("#video-mode").click()');
  await waitFor(second, 'document.body.classList.contains("media-focus")', 'Cannot return to compact mode');
  assert.deepEqual(first.getBounds(), bounds);
  await fs.copyFile(firstPath, thirdPath);
  await fs.copyFile(firstPath, fourthPath);
  let third;
  await require('./smoke-photo-editor')({
    app, win: first, firstPath, waitFor,
    openWhileEditing: async () => {
      const files = await run(second, 'mediaBuds.list()');
      const id = files.find(item => item.name === path.basename(firstPath)).id;
      assert.ok(await run(second, 'mediaBuds.remove(' + JSON.stringify(id) + ').then(() => false, err => err.message.includes("编辑"))'));
      // Publishing a playlist in another window must not block external opens.
      await run(second, 'mediaBuds.getPlaylists().then(lists => mediaBuds.savePlaylists(lists))');
      await new Promise(resolve => setTimeout(resolve, 120));
      await openInExistingInstance(app, thirdPath);
      third = await separate(3, [first, second], thirdPath);
    }
  });
  assert.equal(await run(first, pose), before);
  await waitForView(first, firstPath, 'image');
  await waitForView(second, secondPath, 'image');
  assert.ok(await run(third, "mediaBuds.openPhotos(['missing'], 'all').then(() => false, () => true)"));
  // The renderer can disappear before it acknowledges the click. The observable
  // result is the specific window being destroyed, checked with a timeout below.
  run(third, 'document.querySelector("[data-window-action=close]").click()').catch(() => {});
  await waitFor(first, () => third.isDestroyed(), 'Window close went to the wrong player');
  assert.equal(players().length, 2);
  await run(second, 'document.querySelector(".media-item").dispatchEvent(new MouseEvent("click",{ctrlKey:true,bubbles:true}))');
  await waitFor(first, () => players().length === 3, 'Ctrl+click did not open a separate viewer');
  const clone = players().find(win => win !== first && win !== second);
  await waitFor(clone, 'document.querySelector("#photo")?.naturalWidth > 0', 'Photo did not load in duplicate window');
  clone.close();
  first.close();
  await waitFor(second, () => players().length === 1, 'Closing the original window closed its peers');
  await openInExistingInstance(app, fourthPath);
  const fourth = await separate(2, [second], fourthPath);
  assert.notDeepEqual(second.getPosition(), fourth.getPosition());
  await waitForView(second, secondPath, 'image');
  const ids = await run(second, 'mediaBuds.getPlaylists().then(lists=>lists.find(l=>l.id==="default").mediaIds)');
  assert.equal(new Set(ids).size, 4);
  console.log('Independent image windows verified: batch, subsequent opens, zoom, rotation, close, Ctrl+click and handoff');
};
