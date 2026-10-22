const { spawn } = require('node:child_process');
const path = require('node:path');

async function waitFor(window, filePath) {
  const name = path.basename(filePath);
  for (let attempt = 0; attempt < 80; attempt++) {
    const selected = await window.webContents.executeJavaScript(`({
      title: document.querySelector('#track-title')?.textContent,
      active: document.querySelector('.media-item.active')?.textContent,
      source: document.querySelector('#audio')?.getAttribute('src')
    })`);
    if (selected.title === name && selected.active?.includes(name) && selected.source?.startsWith('mediabuds://media/')) return;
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
  console.log('检查已有实例再次打开文件');
  const args = app.isPackaged ? [secondPath] : [app.getAppPath(), secondPath];
  const child = spawn(process.execPath, args, { windowsHide: true, stdio: 'ignore', env: process.env });
  await new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', (code) => code === 0 ? resolve() : reject(new Error(`第二个实例退出码 ${code}`)));
  });
  console.log('第二个实例已退出');
  await waitFor(window, secondPath);
  const count = await window.webContents.executeJavaScript('window.mediaBuds.list().then(items => items.length)');
  if (count !== 2) throw new Error(`系统文件导入数量错误：${count}`);
}

module.exports = { runExternalOpenSmoke };
