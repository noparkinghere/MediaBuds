const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

async function waitFor(window, condition, message) {
  for (let attempt = 0; attempt < 80; attempt++) {
    if (await window.webContents.executeJavaScript(condition)) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(message);
}

async function waitForView(window, filePath, kind) {
  const name = path.basename(filePath);
  const mediaId = kind === 'image' ? 'photo' : kind;
  await waitFor(window, `(() => {
    const media = document.getElementById('${mediaId}');
    const selected = {
      title: document.querySelector('#track-title')?.textContent,
      active: document.querySelector('.media-item.active')?.textContent,
      source: media.getAttribute('src'),
      imageReady: media.naturalWidth > 0,
    };
    const view = document.getElementById('${kind}-view');
    return selected.title === ${JSON.stringify(name)} && selected.active?.includes(${JSON.stringify(name)})
      && selected.source?.startsWith('mediabuds://media/') && document.body.classList.contains('media-focus')
      && !view.hidden && view.getBoundingClientRect().width >= innerWidth - 2
      && document.querySelectorAll('.media-view:not([hidden])').length === 1
      && ('${kind}' === 'image' ? selected.imageReady : !media.paused && media.currentTime > 0);
  })()`, `播放器未打开系统传入的文件：${name}`);
}

function openInExistingInstance(app, target) {
  const args = app.isPackaged ? [target] : [app.getAppPath(), target];
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, { windowsHide: true, stdio: 'ignore', env: process.env });
    child.once('error', reject);
    child.once('exit', (code) => code === 0 ? resolve() : reject(new Error(`第二个实例退出码 ${code}`)));
  });
}

async function recordVideo(window, target) {
  const bytes = await window.webContents.executeJavaScript(`(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 160;
    canvas.height = 90;
    const context = canvas.getContext('2d');
    const stream = canvas.captureStream(20);
    const recorder = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp8' });
    const chunks = [];
    const stopped = new Promise((resolve, reject) => {
      recorder.ondataavailable = (event) => chunks.push(event.data);
      recorder.onstop = resolve;
      recorder.onerror = reject;
    });
    let frame = 0;
    recorder.start();
    const timer = setInterval(() => {
      context.fillStyle = frame++ % 2 ? '#236e67' : '#347e93';
      context.fillRect(0, 0, 160, 90);
    }, 50);
    await new Promise(resolve => setTimeout(resolve, 4400));
    clearInterval(timer);
    recorder.stop();
    await stopped;
    for (const track of stream.getTracks()) track.stop();
    return [...new Uint8Array(await new Blob(chunks).arrayBuffer())];
  })()`);
  fs.writeFileSync(target, Buffer.from(bytes));
}

async function runExternalOpenSmoke({ app, window, firstPath }) {
  if (!firstPath) throw new Error('缺少首次启动测试文件');
  const secondPath = process.env.MEDIABUDS_SMOKE_OPEN_SECOND;
  if (!secondPath) throw new Error('缺少第二次打开测试文件');
  console.log('检查首次打开文件');
  await waitForView(window, firstPath, 'audio');
  console.log('检查已有实例再次打开文件');
  await openInExistingInstance(app, secondPath);
  await waitForView(window, secondPath, 'image');
  const photoControls = await window.webContents.executeJavaScript(`(() => {
    document.querySelector('#photo-actual').click();
    const actual = document.querySelector('#photo-scale').textContent;
    document.querySelector('#photo-rotate').click();
    const rotated = document.querySelector('#photo').style.transform.includes('rotate(90deg)');
    document.querySelector('#photo-fit').click();
    const fit = document.querySelector('#photo-fit').getAttribute('aria-pressed') === 'true';
    document.querySelector('#back-to-library').click();
    const libraryVisible = !document.body.classList.contains('library-collapsed');
    const audioCleared = document.querySelector('#audio').paused && !document.querySelector('#audio').hasAttribute('src');
    return { actual, rotated, fit, libraryVisible, audioCleared };
  })()`);
  if (photoControls.actual !== '100%' || !photoControls.rotated || !photoControls.fit || !photoControls.libraryVisible || !photoControls.audioCleared)
    throw new Error(`图片浏览控件或关闭后侧栏状态异常：${JSON.stringify(photoControls)}`);

  const videoPath = path.join(path.dirname(secondPath), 'third.webm');
  await recordVideo(window, videoPath);
  await openInExistingInstance(app, videoPath);
  await waitForView(window, videoPath, 'video');
  await waitFor(window, 'document.body.classList.contains("video-controls-hidden")', '视频控件没有自动隐藏');
  const overlay = await window.webContents.executeJavaScript(`(() => {
    const video = document.querySelector('#video');
    video.dispatchEvent(new PointerEvent('pointermove', { bubbles: true }));
    const controls = document.querySelector('#video-view .av-controls');
    const fillsWindow = video.offsetHeight >= innerHeight - 2 && video.offsetWidth >= innerWidth - 2;
    return fillsWindow && !document.body.classList.contains('video-controls-hidden')
      && getComputedStyle(controls).position === 'absolute' && getComputedStyle(controls).backgroundImage.startsWith('linear-gradient(');
  })()`);
  if (!overlay) throw new Error('视频画面未铺满窗口或浮层控件未恢复');
  const fullscreenButton = 'document.querySelector("#video-view .av-options button:last-child").click()';
  await window.webContents.executeJavaScript(fullscreenButton, true);
  await waitFor(window, 'document.fullscreenElement === document.body', '视频无法进入全屏');
  await window.webContents.executeJavaScript(fullscreenButton, true);
  await waitFor(window, '!document.fullscreenElement', '视频无法退出全屏');
  await window.webContents.executeJavaScript('document.querySelector("#back-to-library").click()');
  await waitFor(window, '!document.body.classList.contains("media-focus") && !document.querySelector("#video").hasAttribute("src")', '视频退出后未恢复媒体库');

  const count = await window.webContents.executeJavaScript('window.mediaBuds.list().then(items => items.length)');
  if (count !== 3) throw new Error(`系统文件导入数量错误：${count}`);
  const defaultList = await window.webContents.executeJavaScript(`(async () => {
    const lists = await window.mediaBuds.getPlaylists();
    return {
      items: lists.find(list => list.id === 'default')?.mediaIds.length,
      visible: !!document.querySelector('.playlist-chip[title="默认播放列表"]'),
      favoriteInTree: [...document.querySelectorAll('.playlist-chip')].some(chip => chip.textContent.includes('收藏'))
    };
  })()`);
  if (defaultList.items !== 3 || !defaultList.visible || defaultList.favoriteInTree)
    throw new Error(`系统直接打开文件未进入默认播放列表：${JSON.stringify(defaultList)}`);
}

module.exports = { runExternalOpenSmoke };
