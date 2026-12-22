const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

async function waitFor(window, condition, message, attempts = 80) {
  for (let attempt = 0; attempt < attempts; attempt++) {
    if (typeof condition === 'function' ? condition() : await window.webContents.executeJavaScript(condition)) return;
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

function openInExistingInstance(app, ...targets) {
  const args = app.isPackaged ? targets : [app.getAppPath(), ...targets];
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, { windowsHide: true, stdio: 'ignore', env: process.env });
    child.once('error', reject);
    child.once('exit', (code) => code === 0 ? resolve() : reject(new Error(`第二个实例退出码 ${code}`)));
  });
}

async function recordVideo(window, target, width = 160, height = 90, borders = false, tone = false) {
  const bytes = await window.webContents.executeJavaScript(`(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = ${width};
    canvas.height = ${height};
    const context = canvas.getContext('2d');
    const stream = canvas.captureStream(20);
    let sound;
    if (${tone}) {
      sound = new AudioContext();
      const sink = sound.createMediaStreamDestination();
      const note = sound.createOscillator();
      const level = sound.createGain();
      level.gain.value = .2;
      note.frequency.value = 440;
      note.connect(level).connect(sink);
      stream.addTrack(sink.stream.getAudioTracks()[0]);
      await sound.resume();
      note.start();
    }
    const recorder = new MediaRecorder(stream, { mimeType: sound ? 'video/webm;codecs=vp8,opus' : 'video/webm;codecs=vp8' });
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
      context.fillRect(0, 0, canvas.width, canvas.height);
      if (${borders}) {
        const { width: w, height: h } = canvas;
        context.fillStyle = '#ef3622';
        context.fillRect(0, 0, w, h * .08);
        context.fillStyle = '#38eb43';
        context.fillRect(0, h * .92, w, h * .08);
        context.fillStyle = '#174ae9';
        context.fillRect(0, 0, w * .08, h);
        context.fillStyle = '#f4e631';
        context.fillRect(w * .92, 0, w * .08, h);
      }
    }, 50);
    await new Promise(resolve => setTimeout(resolve, 4400));
    clearInterval(timer);
    recorder.stop();
    await stopped;
    for (const track of stream.getTracks()) track.stop();
    if (sound) await sound.close();
    return [...new Uint8Array(await new Blob(chunks).arrayBuffer())];
  })()`);
  if (bytes.length < 500) throw new Error('No recorded frames');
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

function pressVideoKey(window, code, key = '', shiftKey = false) {
  return window.webContents.executeJavaScript(`document.body.dispatchEvent(new KeyboardEvent('keydown',
    { code: ${JSON.stringify(code)}, key: ${JSON.stringify(key)}, shiftKey: ${shiftKey}, bubbles: true, cancelable: true }))`, true);
}

async function verifyVideoShortcuts(window) {
  const before = window.getBounds();
  const x = 180;
  const y = Math.min(220, Math.round(before.height * 0.4));
  window.webContents.focus();
  const send = (type, dx = 0, dy = 0, origin = before) => window.webContents.sendInputEvent({
    type, x: x + dx, y: y + dy, globalX: origin.x + x + dx, globalY: origin.y + y + dy,
    button: 'left', clickCount: 1, modifiers: type === 'mouseMove' ? ['leftbuttondown'] : []
  });
  send('mouseDown');
  await new Promise(resolve => setTimeout(resolve, 60));
  send('mouseMove', 46, 30);
  await new Promise(resolve => setTimeout(resolve, 60));
  send('mouseUp', 46, 30);
  await waitFor(window, () => {
    const [left, top] = window.getPosition();
    return left === before.x + 46 && top === before.y + 30;
  }, '视频画面拖动未移动窗口');
  const pausedByDrag = await window.webContents.executeJavaScript('document.querySelector("#video").paused');
  if (pausedByDrag) throw new Error('拖动窗口时误触暂停');
  const moved = window.getBounds();
  send('mouseDown', 0, 0, moved);
  send('mouseUp', 0, 0, moved);
  await waitFor(window, 'document.querySelector("#video").paused', '单击画面未暂停');
  const clickStage = () => {
    send('mouseDown', 0, 0, moved);
    send('mouseUp', 0, 0, moved);
  };
  clickStage();
  await waitFor(window, '!document.querySelector("#video").paused && document.querySelector("#video-view .av-play.is-playing .pause-symbol")?.getBoundingClientRect().width > 0', '再次单击未播放或暂停图标不可见');
  clickStage();
  await waitFor(window, 'document.querySelector("#video").paused && document.querySelector("#video-view .play-symbol").getBoundingClientRect().width > 0', '暂停后播放图标不可见');
  await pressVideoKey(window, 'KeyH', 'h');
  await waitFor(window, 'document.querySelector("#video-help").open', 'H 未打开快捷键');
  await pressVideoKey(window, 'KeyH', 'h');
  await waitFor(window, '!document.querySelector("#video-help").open', 'H 未关闭快捷键');
  await window.webContents.executeJavaScript('document.querySelector("[aria-controls=video-help]").click()');
  await waitFor(window, 'document.querySelector("#video-help").open', '说明按钮未打开快捷键');
  clickStage();
  await waitFor(window, '!document.querySelector("#video-help").open && document.querySelector("#video").paused', '关闭说明时误触播放');
  await window.webContents.executeJavaScript(`(() => {
    const info = document.querySelector('[aria-controls=video-help]');
    info.focus();
    info.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', key: ' ', bubbles: true, cancelable: true }));
    info.blur();
  })()`);
  await waitFor(window, '!document.querySelector("#video").paused', '空格未恢复播放');
  await window.webContents.executeJavaScript('document.querySelector("[aria-controls=video-help]").click()');
  await waitFor(window, `(() => {
    const help = document.querySelector('#video-help');
    const bounds = help.getBoundingClientRect();
    return help.open && document.querySelector('#video').paused &&
      bounds.width === innerWidth && bounds.height === innerHeight &&
      getComputedStyle(help, '::backdrop').backdropFilter.includes('blur') &&
      Number(getComputedStyle(help.querySelector('kbd')).fontWeight) >= 700;
  })()`, '快捷键说明未暂停或未铺满窗口');
  await pressVideoKey(window, 'KeyH', 'h');
  await waitFor(window, '!document.querySelector("#video").paused', '关闭快捷键后未恢复播放');
  await pressVideoKey(window, 'Space', ' ');
  await waitFor(window, 'document.querySelector("#video").paused', '空格未暂停播放');
  const result = await window.webContents.executeJavaScript(`(() => {
    const video = document.querySelector('#video');
    const stage = video.parentElement;
    const key = (code, key = '', shiftKey = false) => document.body.dispatchEvent(new KeyboardEvent('keydown',
      { code, key, shiftKey, bubbles: true, cancelable: true }));
    const wheel = (deltaY, ctrlKey = false) => video.dispatchEvent(new WheelEvent('wheel', {
      deltaY, ctrlKey, clientX, clientY, bubbles: true, cancelable: true
    }));
    const bounds = stage.getBoundingClientRect();
    const clientX = bounds.left + bounds.width * 0.3;
    const clientY = bounds.top + bounds.height * 0.6;
    video.currentTime = 1;
    key('ArrowLeft');
    if (video.currentTime !== 0) return '左键快退';
    key('ArrowRight');
    if (Math.abs(video.currentTime - Math.min(5, video.duration)) > 0.1) return '右键快进';
    video.currentTime = 1;
    key('ArrowDown');
    if (video.volume !== 0.9) return '下键降低音量';
    wheel(-120);
    if (video.volume !== 1) return '滚轮增加音量';
    wheel(120);
    if (video.volume !== 0.9) return '滚轮降低音量';
    key('ArrowUp');
    if (video.volume !== 1) return '上键增加音量';
    key('Digit0', '0');
    key('Period', '>', true);
    if (video.playbackRate !== 0.75) return '0 或 > 倍速';
    key('Comma', '<', true);
    if (video.playbackRate !== 0.5) return '< 倍速';
    key('Digit1', '1');
    if (video.playbackRate !== 1) return '1 倍速';
    key('Digit2', '2');
    if (video.playbackRate !== 2) return '2 倍速';
    key('KeyM', 'm');
    if (!video.muted) return '静音';
    wheel(-120, true);
    const zoomed = video.getBoundingClientRect();
    if (zoomed.width <= bounds.width || Math.abs((clientX - zoomed.left) / zoomed.width - 0.3) > 0.005 ||
        Math.abs((clientY - zoomed.top) / zoomed.height - 0.6) > 0.005) return '鼠标锚点缩放';
    wheel(120, true);
    if (video.style.transform) return '滚轮缩回原尺寸';
    wheel(-120, true);
    key('ArrowDown');
    key('KeyM', 'm');
    key('KeyE', 'e');
    return '';
  })()`);
  if (result) throw new Error(`视频快捷键无效：${result}`);
  await waitFor(window, 'window.mediaBuds.getPlaylists().then(lists => lists.find(list => list.id === "favorites").mediaIds.length === 1)', 'E 键收藏失败');
  window.setSize(1000, 600);
  await pressVideoKey(window, 'KeyR', 'r');
  await waitFor(window, `innerWidth === ${before.width} && innerHeight === ${before.height} &&
    (() => { const video = document.querySelector('#video'); return video.volume === 1 && video.playbackRate === 1 &&
      !video.muted && !video.style.transform && video.paused && Math.abs(video.currentTime - 1) < 0.1; })()`, 'R 键未复位窗口和播放参数');
}

async function verifyAudioExport(window, filePath) {
  const controls = `#audio-view .av-controls`;
  await window.webContents.executeJavaScript(`(() => {
    document.querySelector('#toast').textContent = '';
    const speed = document.querySelector('${controls} [data-input="speed"]');
    speed.value = '2';
    speed.dispatchEvent(new Event('change'));
    if (document.querySelector('#audio').playbackRate !== 2) throw new Error('2 倍速未生效');
    const save = document.querySelector('${controls} [data-action="export-speed"]');
    if (save.hidden || save.disabled) throw new Error('音频保存不可用');
    save.click();
  })()`);
  await waitFor(window, 'document.querySelector("#speed-export").open || document.querySelector("#toast").textContent', '音频保存未打开');
  await waitFor(window, '!document.querySelector("#speed-export").open', '音频保存未完成');
  const prefix = path.parse(filePath).name + ' 2x.';
  const output = fs.readdirSync(path.dirname(filePath)).find(name => name.startsWith(prefix));
  if (!output || fs.statSync(path.join(path.dirname(filePath), output)).size < 500) {
    const error = await window.webContents.executeJavaScript('document.querySelector("#toast").textContent');
    throw new Error(`未生成音频文件：${error}`);
  }
  const sample = fs.readFileSync(path.join(path.dirname(filePath), output)).toString('base64');
  const valid = await window.webContents.executeJavaScript(`(async () => {
    const bytes = Uint8Array.from(atob(${JSON.stringify(sample)}), byte => byte.charCodeAt(0));
    const context = new AudioContext();
    try {
      const audio = await context.decodeAudioData(bytes.buffer);
      return audio.duration > 1.25 && audio.duration < 1.85 && audio.getChannelData(0).some(value => Math.abs(value) > 0.03);
    } finally { await context.close(); }
  })()`);
  if (!valid) throw new Error(`重新打开音频文件时，内容或时长不正确`);
  await window.webContents.executeJavaScript(`(() => {
    const speed = document.querySelector('${controls} [data-input="speed"]');
    speed.value = '1';
    speed.dispatchEvent(new Event('change'));
  })()`);
}

async function runExternalOpenSmoke({ app, window, firstPath }) {
  if (process.argv.includes('--smoke-video-fit')) return require('./smoke-video-fit')({
    app, window, firstPath, waitFor, waitForView, pressVideoKey, recordVideo, openInExistingInstance
  });
  if (!firstPath) throw new Error('缺少首次启动测试文件');
  if (process.argv.includes('--smoke-video-export')) {
    await waitForView(window, firstPath, 'video');
    return require('./smoke-video-export')(window, firstPath, waitFor);
  }
  if (firstPath.endsWith('.mp4')) return require('./smoke-video-windows')({
    app, window, firstPath, waitFor, waitForView, openInExistingInstance
  });
  if (firstPath.endsWith('.png')) return require('./smoke-photo-windows')({
    app, window, firstPath, waitFor, waitForView, openInExistingInstance
  });
  const secondPath = process.env.MEDIABUDS_SMOKE_OPEN_SECOND;
  if (!secondPath) throw new Error('缺少第二次打开测试文件');
  console.log('检查首次打开文件');
  await waitForView(window, firstPath, 'audio');
  const run = script => window.webContents.executeJavaScript(script);
  const capture = async name => {
    if (!process.env.MEDIABUDS_CAPTURE_DIR) return;
    fs.mkdirSync(process.env.MEDIABUDS_CAPTURE_DIR, { recursive: true });
    await new Promise(resolve => setTimeout(resolve, 200));
    fs.writeFileSync(path.join(process.env.MEDIABUDS_CAPTURE_DIR, name + '.png'), (await window.webContents.capturePage()).toPNG());
  };
  await waitFor(window, 'innerHeight < 200 && document.querySelector("#music-panel").hidden', '音乐未进入迷你模式');
  await capture('mini');
  await run('document.querySelector("#music-expand").click()');
  await waitFor(window, 'innerHeight > 400 && document.querySelector("#music-tracks [aria-current]") && document.querySelector("#music-lyrics [aria-current]")', '歌单或同步歌词未展开');
  await capture('expanded');
  await run('document.querySelector("#video-mode").click()');
  await waitFor(window, 'innerWidth > 600 && !document.querySelector("#audio").paused && document.querySelector("#music-panel").hidden', '切换主窗口时音频中断');
  const tools = require('./smoke-media-tools')({ run, capture, printToPDF: () => window.webContents.printToPDF({}), wait: (condition, message) => waitFor(window, condition, message) });
  await tools.music();
  await verifyAudioExport(window, firstPath);
  console.log('检查已有实例再次打开文件');
  await openInExistingInstance(app, secondPath);
  await waitForView(window, secondPath, 'image');
  await waitFor(window, 'innerWidth <= 860 && innerHeight <= 580 && getComputedStyle(document.querySelector("#photo-viewport")).cursor === "grab"', '图片未进入可拖动的小窗口');
  await capture('photo');
  await tools.picture(secondPath);
  const initialX = await run('document.querySelector("#photo").getBoundingClientRect().x');
  for (const [type, x] of [['mouseDown', 400], ['mouseMove', 430], ['mouseUp', 430]])
    window.webContents.sendInputEvent({ type, x, y: 230, button: 'left', clickCount: 1, modifiers: type === 'mouseMove' ? ['leftbuttondown'] : [] });
  await waitFor(window, `document.querySelector("#photo").getBoundingClientRect().x > ${initialX + 10}`, '适应窗口时图片无法拖动');
  await run('document.querySelector("#video-mode").click()');
  await waitFor(window, 'innerWidth > 860 && !document.body.classList.contains("media-focus") && document.querySelector("#photo").naturalWidth', '图片返回主窗口失败');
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
  window.webContents.setAudioMuted(true);
  await recordVideo(window, videoPath, 160, 90, false, true);
  await openInExistingInstance(app, videoPath);
  await waitForView(window, videoPath, 'video');
  await tools.video();
  await verifyVideoShortcuts(window);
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
  await pressVideoKey(window, 'Enter', 'Enter');
  await waitFor(window, 'document.fullscreenElement === document.body', '视频无法进入全屏');
  await pressVideoKey(window, 'KeyH', 'h');
  await waitFor(window, 'document.querySelector("#video-help").open', '全屏时 H 未打开快捷键');
  await pressVideoKey(window, 'KeyH', 'h');
  await waitFor(window, '!document.querySelector("#video-help").open && document.fullscreenElement === document.body', '关闭说明时退出了全屏');
  await pressVideoKey(window, 'Escape', 'Escape');
  await waitFor(window, '!document.fullscreenElement', '视频无法退出全屏');
  await pressVideoKey(window, 'KeyF', 'f');
  await waitFor(window, 'document.fullscreenElement === document.body', 'F 键无法进入全屏');
  await pressVideoKey(window, 'KeyF', 'f');
  await waitFor(window, '!document.fullscreenElement', 'F 键无法退出全屏');
  await window.webContents.executeJavaScript('document.querySelector("#video-mode").click()');
  await waitFor(window, '!document.body.classList.contains("media-focus") && document.querySelector("#video").hasAttribute("src")', '切换主窗口时视频源丢失');
  await capture('main-video-controls');
  await window.webContents.executeJavaScript('document.querySelector("#video-mode").click()');
  await waitFor(window, 'document.body.classList.contains("media-focus") && document.querySelector("#video").hasAttribute("src")', '无法在保留视频时进入极简模式');
  await require('./smoke-video-export')(window, videoPath, waitFor, { tone: true });
  const nextPath = path.join(path.dirname(secondPath), 'video-after.webm');
  fs.copyFileSync(videoPath, nextPath);
  // Retain the original same-window handoff/episode checks with multi-window mode disabled.
  await run('document.querySelector("#video-multi-window").click()');
  await openInExistingInstance(app, nextPath);
  await waitForView(window, nextPath, 'video');
  await pressVideoKey(window, 'ArrowLeft', 'ArrowLeft', true);
  await waitForView(window, videoPath, 'video');
  await pressVideoKey(window, 'ArrowRight', 'ArrowRight', true);
  await waitForView(window, nextPath, 'video');
  await window.webContents.executeJavaScript('document.querySelector("#back-to-library").click()');
  await waitFor(window, '!document.body.classList.contains("media-focus") && !document.querySelector("#video").hasAttribute("src")', '视频退出后未恢复媒体库');

  const count = await window.webContents.executeJavaScript('window.mediaBuds.list().then(items => items.length)');
  if (count !== 4) throw new Error(`系统文件导入数量错误：${count}`);
  const defaultList = await window.webContents.executeJavaScript(`(async () => {
    const lists = await window.mediaBuds.getPlaylists();
    return {
      items: lists.find(list => list.id === 'default')?.mediaIds.length,
      visible: !!document.querySelector('.playlist-chip[title="默认播放列表"]'),
      favoriteInTree: [...document.querySelectorAll('.playlist-chip')].some(chip => chip.textContent.includes('收藏'))
    };
  })()`);
  if (defaultList.items !== 4 || !defaultList.visible || defaultList.favoriteInTree)
    throw new Error(`系统直接打开文件未进入默认播放列表：${JSON.stringify(defaultList)}`);
  await tools.compare(secondPath);
}

module.exports = { runExternalOpenSmoke };
