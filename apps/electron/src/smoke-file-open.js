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

async function verifyVideoEdges(window) {
  const capture = await window.webContents.capturePage(undefined, { stayHidden: true });
  const { width, height } = capture.getSize();
  const pixels = capture.toBitmap();
  const x = Math.floor(width / 2);
  const pixel = (y) => {
    const offset = (y * width + x) * 4;
    return [...pixels.subarray(offset, offset + 3)];
  };
  const middle = pixel(Math.floor(height / 2));
  const bars = [pixel(8), pixel(height - 9)].some(edge =>
    edge.length !== 3 || edge.some((channel, index) => Math.abs(channel - middle[index]) > 12));
  if (middle.length !== 3 || Math.max(...middle) < 60 || bars) throw new Error('极简模式窗口边缘未显示视频画面');
}

async function verifySpeedExport(window, kind, filePath) {
  const controls = `#${kind}-view .av-controls`;
  await window.webContents.executeJavaScript(`(() => {
    document.querySelector('#toast').textContent = '';
    const speed = document.querySelector('${controls} [data-input="speed"]');
    speed.value = '2';
    speed.dispatchEvent(new Event('change'));
    if (document.querySelector('#${kind}').playbackRate !== 2) throw new Error('2 倍速未生效');
    const save = document.querySelector('${controls} [data-action="export-speed"]');
    if (save.hidden || save.disabled) throw new Error('倍速保存不可用');
    save.click();
  })()`);
  await waitFor(window, 'document.querySelector("#speed-export").open || document.querySelector("#toast").textContent', '倍速导出未打开');
  await waitFor(window, '!document.querySelector("#speed-export").open', '倍速导出未完成');
  const prefix = path.parse(filePath).name + ' 2x.';
  const output = fs.readdirSync(path.dirname(filePath)).find(name => name.startsWith(prefix));
  if (!output || fs.statSync(path.join(path.dirname(filePath), output)).size < 500) {
    const error = await window.webContents.executeJavaScript('document.querySelector("#toast").textContent');
    throw new Error(`未生成 ${kind} 倍速文件：${error}`);
  }
  const sample = fs.readFileSync(path.join(path.dirname(filePath), output)).toString('base64');
  const valid = await window.webContents.executeJavaScript(`(async () => {
    const bytes = Uint8Array.from(atob(${JSON.stringify(sample)}), byte => byte.charCodeAt(0));
    if ('${kind}' === 'audio') {
      const context = new AudioContext();
      try {
        const audio = await context.decodeAudioData(bytes.buffer);
        return audio.duration > 1.25 && audio.duration < 1.85 && audio.getChannelData(0).some(value => Math.abs(value) > 0.03);
      } finally { await context.close(); }
    }
    const video = document.createElement('video');
    const address = URL.createObjectURL(new Blob([bytes], { type: 'video/webm' }));
    try {
      const duration = await new Promise((resolve, reject) => {
        video.onloadedmetadata = () => {
          if (Number.isFinite(video.duration)) resolve(video.duration);
          else video.currentTime = 1e6;
        };
        video.onseeked = () => resolve(video.currentTime);
        video.onerror = reject;
        video.src = address;
        setTimeout(() => reject(new Error('倍速视频读入超时')), 3000);
      });
      return video.videoWidth === 160 && duration > 1.7 && duration < 2.7;
    } finally { URL.revokeObjectURL(address); }
  })()`);
  if (!valid) throw new Error(`重新打开 ${kind} 倍速文件时，内容或时长不正确`);
  await window.webContents.executeJavaScript(`(() => {
    const speed = document.querySelector('${controls} [data-input="speed"]');
    speed.value = '1';
    speed.dispatchEvent(new Event('change'));
  })()`);
}

async function runExternalOpenSmoke({ app, window, firstPath }) {
  if (!firstPath) throw new Error('缺少首次启动测试文件');
  const secondPath = process.env.MEDIABUDS_SMOKE_OPEN_SECOND;
  if (!secondPath) throw new Error('缺少第二次打开测试文件');
  console.log('检查首次打开文件');
  await waitForView(window, firstPath, 'audio');
  await verifySpeedExport(window, 'audio', firstPath);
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
    video.pause();
    video.dispatchEvent(new PointerEvent('pointermove', { bubbles: true }));
    const controls = document.querySelector('#video-view .av-controls');
    const header = document.querySelector('.player-header');
    const fillsWindow = video.offsetHeight >= innerHeight - 2 && video.offsetWidth >= innerWidth - 2;
    return fillsWindow && !document.body.classList.contains('video-controls-hidden')
      && getComputedStyle(controls).position === 'absolute' && getComputedStyle(controls).backgroundColor === 'rgba(0, 0, 0, 0)'
      && getComputedStyle(header).position === 'absolute' && getComputedStyle(header).backgroundColor === 'rgba(0, 0, 0, 0)'
      && getComputedStyle(document.querySelector('.app-topbar')).display === 'none';
  })()`);
  if (!overlay) throw new Error('视频画面未铺满窗口或浮层控件未恢复');
  await verifyVideoEdges(window);
  await waitFor(window, 'document.body.classList.contains("video-controls-hidden") && document.querySelector("#video").paused', '暂停时视频控件没有自动隐藏');
  await verifyVideoEdges(window);
  await window.webContents.executeJavaScript('document.querySelector("#video").dispatchEvent(new PointerEvent("pointermove", { bubbles: true }))');
  const fullscreenButton = 'document.querySelector("#video-view .av-options button:last-child").click()';
  await window.webContents.executeJavaScript(fullscreenButton, true);
  await waitFor(window, 'document.fullscreenElement === document.body', '视频无法进入全屏');
  await window.webContents.executeJavaScript(fullscreenButton, true);
  await waitFor(window, '!document.fullscreenElement', '视频无法退出全屏');
  await window.webContents.executeJavaScript('document.querySelector("#video-mode").click()');
  await waitFor(window, '!document.body.classList.contains("media-focus") && document.querySelector("#video").hasAttribute("src")', '切换主窗口时视频源丢失');
  await window.webContents.executeJavaScript('document.querySelector("#video-mode").click()');
  await waitFor(window, 'document.body.classList.contains("media-focus") && document.querySelector("#video").hasAttribute("src")', '无法在保留视频时进入极简模式');
  await verifySpeedExport(window, 'video', videoPath);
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
