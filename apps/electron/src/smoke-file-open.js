const { spawn } = require('node:child_process');
const path = require('node:path');

async function waitFor(window, filePath) {
  const name = path.basename(filePath);
  const image = /\.png$/i.test(name);
  for (let attempt = 0; attempt < 80; attempt++) {
    const selected = await window.webContents.executeJavaScript(`({
      title: document.querySelector('#track-title')?.textContent,
      active: document.querySelector('.media-item.active')?.textContent,
      source: document.querySelector('${image ? '#photo' : '#audio'}')?.getAttribute('src'),
      imageReady: document.querySelector('#photo')?.naturalWidth > 0,
      sidebarHidden: document.body.classList.contains('library-collapsed')
    })`);
    if (selected.title === name && selected.active?.includes(name) && selected.source?.startsWith('mediabuds://media/')
        && selected.sidebarHidden && (!image || selected.imageReady)) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`播放器未打开系统传入的文件：${name}`);
}

async function runExternalOpenSmoke({ app, window, firstPath }) {
  if (!firstPath) throw new Error('缺少首次启动测试文件');
  const secondPath = process.env.MEDIABUDS_SMOKE_OPEN_SECOND;
  if (!secondPath) throw new Error('缺少第二次打开测试文件');
  console.log('检查首次打开文件');
  await waitFor(window, firstPath);
  const audioPlaying = await window.webContents.executeJavaScript('!document.querySelector("#audio").paused');
  if (!audioPlaying) throw new Error('从系统直接打开音频后没有自动播放');
  console.log('检查已有实例再次打开文件');
  const args = app.isPackaged ? [secondPath] : [app.getAppPath(), secondPath];
  const child = spawn(process.execPath, args, { windowsHide: true, stdio: 'ignore', env: process.env });
  await new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', (code) => code === 0 ? resolve() : reject(new Error(`第二个实例退出码 ${code}`)));
  });
  console.log('第二个实例已退出');
  await waitFor(window, secondPath);
  const photoControls = await window.webContents.executeJavaScript(`(() => {
    document.querySelector('#photo-actual').click();
    const actual = document.querySelector('#photo-scale').textContent;
    document.querySelector('#photo-rotate').click();
    const rotated = document.querySelector('#photo').style.transform.includes('rotate(90deg)');
    document.querySelector('#photo-fit').click();
    const fit = document.querySelector('#photo-scale').textContent;
    document.querySelector('#close-current').click();
    const libraryVisible = !document.body.classList.contains('library-collapsed');
    return { actual, rotated, fit, libraryVisible };
  })()`);
  if (photoControls.actual !== '100%' || !photoControls.rotated || photoControls.fit !== '适应窗口' || !photoControls.libraryVisible)
    throw new Error(`图片浏览控件或关闭后侧栏状态异常：${JSON.stringify(photoControls)}`);
  const count = await window.webContents.executeJavaScript('window.mediaBuds.list().then(items => items.length)');
  if (count !== 2) throw new Error(`系统文件导入数量错误：${count}`);
  const defaultList = await window.webContents.executeJavaScript(`(async () => {
    const lists = await window.mediaBuds.getPlaylists();
    return {
      items: lists.find(list => list.id === 'default')?.mediaIds.length,
      visible: !!document.querySelector('.playlist-chip[title="默认播放列表"]'),
      favoriteInTree: [...document.querySelectorAll('.playlist-chip')].some(chip => chip.textContent.includes('收藏'))
    };
  })()`);
  if (defaultList.items !== 2 || !defaultList.visible || defaultList.favoriteInTree)
    throw new Error(`系统直接打开文件未进入默认播放列表：${JSON.stringify(defaultList)}`);
}

module.exports = { runExternalOpenSmoke };
