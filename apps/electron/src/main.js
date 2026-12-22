const { app, BrowserWindow, dialog, net, protocol, screen, shell, clipboard, ClipboardItem } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { Readable } = require('node:stream');
const { MediaStore } = require('./store');
const { windowArea, centeredBounds, fitVideoBounds } = require('./video-window');
const { collectMedia } = require('./folder');
const { mediaPathsFromArgs, planMediaWindows, windowPosition } = require('./external-open');
const { createAssociationGuide } = require('./association-guide');
const { createBilibili } = require('./bilibili');
const { createSpeedOutput } = require('./media-output');
const { runExternalOpenSmoke } = require('./smoke-file-open');
const { mediaExtensions, rangeFor } = require('@mediabuds/core');

protocol.registerSchemesAsPrivileged([{ scheme: 'mediabuds', privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true, corsEnabled: true } }]);
let store;
let mainWindow;
let associationGuide;
const playerWindows = new Set();
const photoEdits = new Map();
const defaultWindowSize = { width: 1240, height: 800 };
const pendingOpenPaths = new Set();
const externalOpenSmoke = process.argv.includes('--smoke-open');
const uiSmoke = process.argv.includes('--smoke-ui');
const basicSmoke = process.argv.includes('--smoke-test');
let smokeDataDir;
let smokeMediaDir;
if (process.env.MEDIABUDS_SMOKE_OPEN_DATA) app.setPath('userData', process.env.MEDIABUDS_SMOKE_OPEN_DATA);
if (uiSmoke || basicSmoke) {
  smokeDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mediabuds-ui-'));
  app.setPath('userData', smokeDataDir);
}
const hasSingleInstanceLock = app.requestSingleInstanceLock();
if (!hasSingleInstanceLock) app.quit();
else {
  for (const source of mediaPathsFromArgs(process.argv.slice(1))) pendingOpenPaths.add(source);
  app.on('second-instance', (_event, commandLine) => {
    const sources = mediaPathsFromArgs(commandLine.slice(1));
    for (const source of sources) pendingOpenPaths.add(source);
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (sources.length) mainWindow.webContents.send('mediabuds:external-open');
      else activatePlayer(mainWindow);
    }
  });
}
function activatePlayer(win) {
  if (externalOpenSmoke && !win.isVisible() && !win.isMinimized()) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}
function bindHandler(win, method, operation) {
  win.webContents.ipc.handle(`mediabuds:${method}`, async (event, ...args) => {
    if (event.sender !== win.webContents || event.senderFrame !== event.sender.mainFrame) return;
    try {
      const result = await operation(...args);
      if (method === 'savePlaylists' || (method === 'remove' && result) ||
          ((method === 'takePendingOpen' || method === 'importFiles') && result.length) ||
          (method === 'mediaFile' && args[1] === 'siblings')) {
        for (const peer of playerWindows) if (peer !== win && !peer.isDestroyed())
          peer.webContents.send('mediabuds:library-changed');
      }
      return result;
    }
    catch (error) { return { __error: error.message || String(error) }; }
  });
}
async function waitForLayout(window, layout) {
  const className = layout === 'mobile' ? 'layout-mobile' : 'layout-desktop';
  for (let attempt = 0; attempt < 20; attempt++) {
    if (await window.webContents.executeJavaScript(`document.body.classList.contains('${className}')`)) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  const state = await window.webContents.executeJavaScript('({ width: innerWidth, height: innerHeight, classes: document.body.className, theme: document.documentElement.dataset.theme })');
  throw new Error(`${layout === 'mobile' ? '竖屏' : '横屏'}布局未激活：${JSON.stringify(state)}`);
}
function createWindow(initial = null, opener = null) {
  const smoke = process.argv.includes('--smoke-test') || uiSmoke || externalOpenSmoke;
  const origin = opener && (opener.isMinimized() ? opener.getNormalBounds() : opener.getBounds());
  const display = origin ? screen.getDisplayMatching(origin) : screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const area = windowArea(display);
  // Keep even the temporary library window on the intended monitor while the
  // renderer waits for video metadata. Cascade new players at their final size.
  const bounds = centeredBounds(area, origin || area, defaultWindowSize);
  const window = new BrowserWindow({
    show: !smoke && !initial, ...bounds, minWidth: Math.min(320, area.width), minHeight: Math.min(300, area.height),
    frame: process.platform !== 'win32',
    backgroundColor: '#101318', title: 'MediaBuds', icon: path.join(__dirname, '..', 'assets', 'app.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: !smoke }
  });
  if (externalOpenSmoke && (process.argv.includes('--smoke-video-fit') || process.argv.includes('--smoke-video-export'))) window.webContents.setAudioMuted(true);
  playerWindows.add(window);
  mainWindow ??= window;
  registerWindowActions(window, initial, bounds);
  window.on('focus', () => {
    // When single-window video playback is selected, reuse the last active
    // player. Already queued file requests still belong to their receiver.
    if (!pendingOpenPaths.size) mainWindow = window;
  });
  window.on('closed', () => {
    playerWindows.delete(window);
    if (mainWindow !== window) return;
    mainWindow = playerWindows.values().next().value ?? null;
    if (mainWindow && pendingOpenPaths.size) mainWindow.webContents.send('mediabuds:external-open');
  });
  window.setMenuBarVisibility(false);
  window.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event) => event.preventDefault());
  if (initial) {
    if (!smoke) window.once('ready-to-show', () => window.show());
    return;
  }
  if (externalOpenSmoke) window.webContents.once('did-finish-load', () => {
    runExternalOpenSmoke({ app, window, firstPath: mediaPathsFromArgs(process.argv.slice(1))[0] })
      .then(() => { console.log('系统文件打开检查通过：首次启动、已有实例再次打开'); app.exit(0); })
      .catch((error) => { console.error(error); app.exit(1); });
  });
  if (uiSmoke) window.webContents.once('did-finish-load', async () => {
    try {
      const result = await window.webContents.executeJavaScript(`(async () => {
        const pause = () => new Promise(resolve => setTimeout(resolve, 80));
        await pause();
        const icon = document.querySelector('.topbar-icon img');
        if (!icon?.complete || !icon.naturalWidth || !document.querySelector('link[rel="icon"]'))
          throw new Error('应用图标未加载');
        const online = document.querySelector('#open-online');
        online.click();
        const services = document.querySelector('#online-services');
        if (online.textContent !== '在线流媒体' || !services.open) throw new Error('流媒体平台选择未打开');
        services.querySelector('[value="bilibili"]').click();
        for (let i = 0; i < 25 && document.querySelector('#dialog-backdrop').classList.contains('hidden'); i++)
          await pause();
        const onlineInput = document.querySelector('#dialog-input');
        if (onlineInput.inputMode !== 'url' || document.querySelector('#dialog-backdrop').classList.contains('hidden'))
          throw new Error('选择 B 站后未打开链接输入框');
        document.querySelector('#dialog-cancel').click();
        const tools = [...document.querySelectorAll('.topbar-actions button')];
        if (tools.length !== 3 || tools.some(button => button.textContent.trim() || !button.title || !button.querySelector('svg')))
          throw new Error('Expected three labeled icons');
        document.querySelector('#language-toggle').click();
        document.querySelector('#language-menu [data-language="en"]').click();
        document.querySelector('#settings-toggle').click();
        const settings = document.querySelector('#settings-dialog');
        if (!settings.open || document.documentElement.lang !== 'en' || localStorage.getItem('mediabuds-language') !== 'en' ||
            document.querySelector('#settings-title').textContent !== 'Settings' ||
            document.querySelector('[data-page=defaults]').textContent.trim() !== 'Default apps' || settings.offsetWidth !== innerWidth || settings.offsetHeight !== innerHeight ||
            document.querySelector('#welcome-import').textContent !== 'Choose files')
          throw new Error('English settings failed');
        settings.querySelector('[data-language="zh-CN"]').click();
        document.querySelector('#settings-close').click();
        if (settings.open || tools[0].title !== '设置' || document.querySelector('#settings-title').textContent !== '设置')
          throw new Error('Chinese settings failed');
        if (document.documentElement.dataset.theme !== 'sky' || document.querySelector('[data-theme-mode=system]'))
          throw new Error('Expected Sky Blue on a fresh installation');
        const themeButton = document.querySelector('#theme-toggle');
        themeButton.click();
        if (themeButton.getAttribute('aria-expanded') !== 'true') throw new Error('主题菜单未打开');
        document.querySelector('[data-theme-mode="light"]').click();
        if (document.documentElement.dataset.theme !== 'light' || localStorage.getItem('mediabuds-theme') !== 'light')
          throw new Error('浅色主题未生效或未保存');
        const lightSidebar = getComputedStyle(document.querySelector('.library-pane')).backgroundColor;
        themeButton.click();
        document.querySelector('[data-theme-mode="dark"]').click();
        if (document.documentElement.dataset.theme !== 'dark' || localStorage.getItem('mediabuds-theme') !== 'dark' ||
            getComputedStyle(document.querySelector('.library-pane')).backgroundColor === lightSidebar)
          throw new Error('深色主题未生效');
        themeButton.click();
        document.querySelector('[data-theme-mode="sky"]').click();
        if (document.documentElement.dataset.theme !== 'sky')
          throw new Error('晴空蓝主题未生效');
        const pane = document.querySelector('.library-pane').getBoundingClientRect();
        const tree = document.querySelector('#library-tree-content').getBoundingClientRect();
        const imports = document.querySelector('.import-actions').getBoundingClientRect();
        if (tree.height < 350 || Math.abs(imports.bottom - pane.bottom) > 2) throw new Error('侧栏层级区域或底部导入按钮布局错误');
        const heading = document.querySelector('.playlist-heading .playlist-toggle');
        if (!heading || heading.tagName === 'BUTTON' || !document.querySelector('#library-tree-content').getBoundingClientRect().height)
          throw new Error('媒体播放列表顶层不应折叠');
        const treeRows = [...document.querySelectorAll('.media-section-toggle, .playlist-chip')];
        const labelStart = treeRows[0].querySelector('.tree-label').getBoundingClientRect().left;
        for (const row of treeRows) {
          const rect = row.getBoundingClientRect();
          if (rect.left - tree.left > 1 || tree.right - rect.right > 8 || rect.height > 36)
            throw new Error('媒体库顶层行未占满可用宽度或间距过大');
          const icon = row.querySelector('.tree-chevron').getBoundingClientRect();
          const label = row.querySelector('.tree-label').getBoundingClientRect();
          if (Math.abs(icon.y + icon.height / 2 - label.y - label.height / 2) > 1 || Math.abs(label.left - labelStart) > 1)
            throw new Error('媒体库折叠图标和文字未对齐');
        }
        const defaultChip = document.querySelector('.playlist-chip[title="默认播放列表"]');
        if (!defaultChip || [...document.querySelectorAll('.playlist-chip')].some(item => item.textContent.includes('收藏')))
          throw new Error('默认播放列表或收藏层级错误');
        defaultChip.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 80, clientY: 80 }));
        if ([...document.querySelectorAll('#item-menu button')].some(item => /重命名|移除/.test(item.textContent)))
          throw new Error('默认播放列表不能重命名或移除');
        document.querySelector('#toggle-media-list').click();
        if (document.querySelector('#toggle-media-list').getAttribute('aria-expanded') !== 'false' ||
            document.querySelector('#media-list').getBoundingClientRect().height) throw new Error('播放文件收起失败');
        document.querySelector('#toggle-media-list').click();
        const chip = [...document.querySelectorAll('.playlist-chip')].find(item => item.textContent.includes('Smoke'));
        if (!chip) throw new Error('播放列表未加载');
        chip.click();
        if (!document.querySelector('#folder-tree')) throw new Error('用户播放列表展开失败');
        if (document.querySelector('.playlist-chip[title="默认播放列表"]')?.getAttribute('aria-expanded') !== 'true')
          throw new Error('展开另一个播放列表时默认播放列表被收起');
        [...document.querySelectorAll('.playlist-chip')].find(item => item.textContent.includes('Smoke')).click();
        if (document.querySelector('#folder-tree')) throw new Error('用户播放列表收起失败');
        [...document.querySelectorAll('.playlist-chip')].find(item => item.textContent.includes('Smoke')).click();
        if (document.querySelectorAll('.tree-item').length !== 3) throw new Error('目录树项目数量错误');
        const folders = [...document.querySelectorAll('.tree-folder > summary')].map(item => item.textContent);
        if (folders.join('/') !== '第一季/空目录') throw new Error('子目录树错误: ' + folders.join('/'));
        if (!document.querySelector('#folder-tree > .tree-item')?.textContent.includes('trailer')) throw new Error('根目录文件没有排在文件夹前');
        if (!document.querySelector('.tree-folder > .tree-item')?.textContent.includes('episode2')) throw new Error('子目录文件没有排在目录前');
        const nestedFiles = [...document.querySelectorAll('#folder-tree > .tree-folder > .tree-item')].map(item => item.textContent);
        if (!nestedFiles[0]?.includes('episode2') || !nestedFiles[1]?.includes('episode10'))
          throw new Error('子目录媒体文件没有按名称排序');
        const treeItem = document.querySelector('.tree-item');
        treeItem.click();
        await pause();
        if (!document.querySelector('#audio').paused) throw new Error('单击播放列表条目后意外自动播放');
        if (!treeItem.isConnected || document.body.classList.contains('library-collapsed'))
          throw new Error('单击预览后播放列表条目或侧栏状态异常');
        treeItem.click();
        await pause();
        if (document.querySelector('#audio').paused || !document.body.classList.contains('library-collapsed'))
          throw new Error('双击播放列表条目后没有播放或收起侧栏');
        document.querySelector('#close-current').click();
        const mediaItem = document.querySelector('.media-item');
        mediaItem.click();
        await pause();
        if (!mediaItem.isConnected || !document.querySelector('#audio').paused || document.body.classList.contains('library-collapsed'))
          throw new Error('单击媒体文件后预览或侧栏状态异常');
        mediaItem.click();
        await pause();
        if (document.querySelector('#audio').paused || !document.body.classList.contains('library-collapsed'))
          throw new Error('双击媒体文件后没有播放或收起侧栏');
        document.querySelector('#close-current').click();
        const lists = await window.mediaBuds.getPlaylists();
        if (lists.find(item => item.name === 'Smoke')?.mediaIds.length !== 3) throw new Error('关闭播放错误地移除了条目');
        if (document.querySelectorAll('.media-item').length !== 3) throw new Error('媒体列表被改变');
        let contextIndex = 0;
        const context = (element) => {
          contextIndex++;
          if (!element) throw new Error('右键目标不存在，步骤 ' + contextIndex);
          element.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 80, clientY: 80 }));
        };
        const menu = (label) => {
          const option = [...document.querySelectorAll('#item-menu button')].find(item => item.textContent.includes(label));
          if (!option) throw new Error('菜单缺少 ' + label);
          option.click();
        };
        const waitForPlaylistUpdate = async (ready, operation) => {
          for (let i = 0; i < 50; i++) {
            if (ready()) return;
            await pause();
          }
          throw new Error(operation + '超时，最后的提示为 ' + document.querySelector('#toast').textContent);
        };
        // Save and import use IPC. A fixed delay can observe the old list or
        // start the next operation before the previous view has rendered.
        const submitDialog = async (operation, ready, name) => {
          await waitForPlaylistUpdate(() => !document.querySelector('#dialog-backdrop').classList.contains('hidden'), operation);
          if (name) document.querySelector('#dialog-input').value = name;
          document.querySelector('#app-dialog').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
          await waitForPlaylistUpdate(ready, operation);
        };
        context(document.querySelector('#folder-tree > .tree-item'));
        menu('重命名文件');
        await submitDialog('重命名文件', () => document.querySelector('#folder-tree > .tree-item')?.textContent.includes('预告片'), '预告片');
        if (document.querySelector('.media-item')?.textContent.includes('预告片')) throw new Error('文件重命名影响媒体列表');
        if (window.mediaBuds.showInFolder) {
          for (const selector of ['.media-item', '#folder-tree > .tree-item']) {
            context(document.querySelector(selector));
            menu('打开文件所在位置');
            await pause();
          }
          const rejected = await window.mediaBuds.showInFolder('missing-id').then(() => false, () => true);
          if (!rejected) throw new Error('无效媒体 ID 应被拒绝');
        }
        context(document.querySelector('.playlist-chip.active'));
        menu('重命名播放列表');
        await submitDialog('重命名播放列表', () => document.querySelector('.playlist-chip.active')?.title === '已重命名', '已重命名');
        if (!(await window.mediaBuds.getPlaylists()).some(item => item.name === '已重命名')) throw new Error('播放列表重命名失败');
        context(document.querySelector('.tree-folder > summary'));
        menu('重命名目录');
        await submitDialog('重命名目录', () => document.querySelector('.tree-folder > summary')?.textContent.includes('第 1 季'), '第 1 季');
        context(document.querySelector('.playlist-chip.active'));
        menu('保存为播放列表文件');
        await waitForPlaylistUpdate(() => document.querySelector('#toast').textContent === '已保存「已重命名」播放列表文件', '保存播放列表');
        document.querySelector('#import-list').click();
        await waitForPlaylistUpdate(() => document.querySelector('.playlist-chip.active')?.title === '已重命名 (2)', '导入播放列表');
        const imported = (await window.mediaBuds.getPlaylists()).find(item => item.name === '已重命名 (2)');
        if (!imported || !imported.folders.includes('第 1 季/空目录') ||
            !Object.values(imported.names).includes('预告片')) throw new Error('播放列表文件往返丢失结构或名称');
        context(document.querySelector('.playlist-chip.active'));
        menu('移除播放列表');
        await submitDialog('移除播放列表', () => !document.querySelector('.playlist-chip[title="已重命名 (2)"]'));
        if ((await window.mediaBuds.getPlaylists()).some(item => item.name === '已重命名 (2)')) throw new Error('右键移除播放列表失败');
        const renamedChip = [...document.querySelectorAll('.playlist-chip')].find(item => item.title === '已重命名');
        if (!renamedChip) throw new Error('重命名后的播放列表不存在');
        if (renamedChip.getAttribute('aria-expanded') === 'true') renamedChip.click();
        [...document.querySelectorAll('.playlist-chip')].find(item => item.title === '已重命名').click();
        context(document.querySelector('#folder-tree > .tree-item'));
        menu('从当前播放列表移除');
        await waitForPlaylistUpdate(() => document.querySelectorAll('.tree-item').length === 2, '从播放列表移除文件');
        if (document.querySelectorAll('.tree-item').length !== 2 || document.querySelectorAll('.media-item').length !== 3) throw new Error('右键移除文件影响媒体列表');
        context(document.querySelector('.tree-folder > summary'));
        menu('从当前播放列表移除目录');
        await submitDialog('移除目录', () => !document.querySelector('.tree-item'));
        if (document.querySelectorAll('.tree-item').length !== 0 || document.querySelectorAll('.media-item').length !== 3) throw new Error('右键移除目录范围错误');
        const waitForList = async (name) => {
          await waitForPlaylistUpdate(() => document.querySelector('.playlist-chip.active')?.title === name &&
            document.querySelector('#toast').textContent.startsWith('已加载 '), '导入文件夹 ' + name);
          const list = (await window.mediaBuds.getPlaylists()).find(item => item.name === name);
          if (!list) throw new Error('导入文件夹未创建 ' + name);
          return list;
        };
        document.querySelector('#import-folder').click();
        const firstFolder = await waitForList('当前播放列表');
        if (!firstFolder.folders.includes('第一季/空目录') || !Object.values(firstFolder.paths).includes('')) throw new Error('导入文件夹目录结构错误');
        document.querySelector('#toast').textContent = '';
        document.querySelector('#import-folder').click();
        await waitForList('当前播放列表 2');
        document.querySelector('#clear-playlists').click();
        await submitDialog('清空全部播放列表', () => document.querySelectorAll('.playlist-chip').length === 1);
        const remaining = await window.mediaBuds.getPlaylists();
        if (remaining.length !== 2 || remaining.some(item => item.mediaIds.length) ||
            !remaining.some(item => item.id === 'favorites') || !remaining.some(item => item.id === 'default' && item.name === '默认播放列表'))
          throw new Error('清空全部播放列表失败');
        return true;
      })()`);
      if (!result) throw new Error('界面交互检查失败');
      window.setSize(390, 780);
      await waitForLayout(window, 'mobile');
      const mobileSelection = await window.webContents.executeJavaScript(`(async () => {
        if (!document.body.classList.contains('layout-mobile')) throw new Error('竖屏布局未启用');
        document.body.classList.add('library-open');
        const item = document.querySelector('.media-item');
        item.click();
        await new Promise(resolve => setTimeout(resolve, 80));
        const previewOpen = item.isConnected && document.body.classList.contains('library-open') && document.querySelector('#audio').paused;
        item.click();
        await new Promise(resolve => setTimeout(resolve, 80));
        const playbackClosed = !document.body.classList.contains('library-open') && !document.querySelector('#audio').paused;
        document.querySelector('#close-current').click();
        return { previewOpen, playbackClosed };
      })()`);
      if (!mobileSelection.previewOpen || !mobileSelection.playbackClosed)
        throw new Error(`竖屏列表单击预览或双击播放异常：${JSON.stringify(mobileSelection)}`);
      const counts = await window.webContents.executeJavaScript(`(async () => {
        const find = selector => document.querySelector(selector);
        const wait = async ready => {
          for (let i = 0; i < 80; i++) {
            if (ready()) return;
            await new Promise(resolve => setTimeout(resolve, 50));
          }
          throw new Error('Settings timeout');
        };
        find('#settings-toggle').click();
        find('[data-page=appearance]').click();
        const themes = document.querySelectorAll('#theme-grid button');
        if (themes.length !== 14) throw new Error('Missing themes');
        for (const button of themes) {
          button.click();
          if (button.getAttribute('aria-pressed') !== 'true' || find('#settings-dialog').scrollWidth > innerWidth)
            throw new Error('Theme selection or layout failed');
        }
        find('#theme-grid [data-theme-mode=sky]').click();
        find('[data-page=playback]').click();
        const multiWindow = find('#video-multi-window');
        if (!multiWindow.checked || !multiWindow.getBoundingClientRect().width)
          throw new Error('Video windows should be enabled by default');
        multiWindow.click();
        const rate = find('#video-rate');
        rate.value = '1.5';
        rate.dispatchEvent(new Event('change'));
        find('#remember-rate').click();
        const speed = find('#video-view [data-input=speed]');
        speed.value = '2';
        speed.dispatchEvent(new Event('change'));
        if (rate.value !== '2' || find('#audio').playbackRate !== 1 || find('#video').playbackRate !== 2)
          throw new Error('Video rate should only affect local video');
        find('[data-page=music-settings]').click();
        const mode = find('#music-mode');
        const bass = find('#music-equalizer input');
        mode.value = 'one';
        mode.dispatchEvent(new Event('change'));
        bass.value = '3';
        bass.dispatchEvent(new Event('input'));
        find('[data-page=backup]').click();
        find('#backup-method').value = 'key';
        find('#backup-method').dispatchEvent(new Event('change'));
        find('#generate-key').click();
        find('#export-config').click();
        await wait(() => !find('#export-config').disabled);
        musicPreferences.set({ mode: 'sequence', bands: [0, 0, 0, 0, 0] });
        find('#theme-grid [data-theme-mode=rose]').click();
        multiWindow.click();
        find('#remember-rate').click();
        rate.value = '1';
        rate.dispatchEvent(new Event('change'));
        find('#import-config').click();
        await wait(() => !find('#config-preview').hidden);
        if (!multiWindow.checked || rate.value !== '1' || mode.value !== 'sequence' || bass.value !== '0' || document.documentElement.dataset.theme !== 'rose')
          throw new Error('Import applied before confirmation');
        find('#restore-config').click();
        if (multiWindow.checked || videoPreferences.get().multiWindow || rate.value !== '2' || !find('#remember-rate').checked || document.documentElement.dataset.theme !== 'sky' ||
            mode.value !== 'one' || bass.value !== '3' || find('#listen-mode').value !== 'one' ||
            JSON.parse(localStorage.getItem('mediabuds-video')).rate !== 2)
          throw new Error('Failed to restore portable preferences');
        find('[data-page=defaults]').click();
        await wait(() => find('#format-groups input'));
        if (!find('[value=mp4]').checked) throw new Error('Missing Windows default');
        find('[data-select=audio]').click();
        find('[value=jpg]').click();
        find('[data-page=general]').click();
        find('[data-page=defaults]').click();
        const review = find('#pending-formats').textContent;
        if (review.includes('.mp4') || !review.includes('.jpg') || !review.includes('.mp3'))
          throw new Error('Incorrect pending changes');
        find('#apply-defaults').click();
        await wait(() => find('#apply-defaults').disabled && !find('#pending-formats').textContent);
        find('#settings-close').click();
        return [...document.querySelectorAll('#format-groups fieldset')].map(group => group.querySelectorAll('input').length);
      })()`);
      if (counts.join() !== Object.values(mediaExtensions).map(items => items.length).join() || BrowserWindow.getAllWindows().length !== 1)
        throw new Error('Expected all format groups inside the main window');
      const preferences = JSON.parse(fs.readFileSync(path.join(app.getPath('userData'), 'association-guide.json'), 'utf8'));
      if (associationGuide.needsWelcome() || preferences.extensions.length !== mediaExtensions.audio.length + 2)
        throw new Error('引导完成状态未保存');
      console.log('媒体库、播放列表和首次默认应用引导检查通过');
      app.exit(0);
    } catch (error) { console.error(error); app.exit(1); }
  });
  if (process.argv.includes('--smoke-test')) window.webContents.once('did-finish-load', async () => {
    try {
      const ready = await window.webContents.executeJavaScript('window.mediaBuds.list().then(items => Array.isArray(items) && Boolean(document.querySelector("#media-list")))');
      if (!ready) throw new Error('共享界面或媒体库桥接不可用');
      window.setSize(390, 780);
      await waitForLayout(window, 'mobile');
      window.setSize(1200, 320);
      await waitForLayout(window, 'desktop');
      const diagnosis = await window.webContents.executeJavaScript(`(async () => {
        const items = await window.mediaBuds.list();
        const sample = items.find(item => item.kind === 'video' && item.name.toLowerCase().endsWith('.mp4'));
        if (!sample) return { empty: true };
        const video = document.querySelector('#video');
        const url = await window.mediaBuds.mediaUrl(sample.id);
        video.src = url;
        await new Promise(resolve => { video.addEventListener('loadedmetadata', resolve, { once:true }); video.addEventListener('error', resolve, { once:true }); setTimeout(resolve, 5000); });
        return { state: video.readyState, error: video.error?.code };
      })()`);
      if (!diagnosis.empty && diagnosis.state < 1) throw new Error(`MP4 无法加载：${JSON.stringify(diagnosis)}`);
      console.log('共享界面、桥接、横竖屏布局检查通过');
      app.exit(0);
    } catch (error) { console.error(error); app.exit(1); }
  });
}
if (hasSingleInstanceLock) app.whenReady().then(() => {
  if (process.platform === 'win32') app.setAppUserModelId('com.mediabuds.desktop');
  associationGuide = createAssociationGuide({ smoke: uiSmoke });
  store = new MediaStore(path.join(app.getPath('userData'), 'library'));
  if (uiSmoke) {
    smokeMediaDir = path.join(smokeDataDir, 'samples');
    fs.mkdirSync(path.join(smokeMediaDir, '第一季', '空目录'), { recursive: true });
    const samples = ['episode10.wav', 'episode2.wav', 'trailer.wav'].map((name) => {
      const folderPath = name === 'trailer.wav' ? '' : '第一季';
      const source = path.join(smokeMediaDir, folderPath, name);
      const wav = Buffer.alloc(16044);
      wav.write('RIFF', 0); wav.writeUInt32LE(wav.length - 8, 4); wav.write('WAVEfmt ', 8);
      wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
      wav.writeUInt32LE(8000, 24); wav.writeUInt32LE(16000, 28);
      wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(wav.length - 44, 40);
      fs.writeFileSync(source, wav);
      return { source, folderPath };
    });
    const added = store.import(samples);
    store.savePlaylists([{ id: 'smoke-list', name: 'Smoke', mediaIds: added.map((item) => item.id),
      paths: Object.fromEntries(added.map((item) => [item.id, item.folderPath])),
      names: {}, folders: ['第一季', '第一季/空目录'], treeVersion: 2 }]);
  }
  protocol.handle('mediabuds', async (request) => {
    const url = new URL(request.url);
    if (url.hostname !== 'media' || request.method !== 'GET') return new Response('Not found', { status: 404 });
    const source = store.pathFor(decodeURIComponent(url.pathname.slice(1)));
    if (!source) return new Response('Not found', { status: 404 });
    try {
      const stat = fs.statSync(source);
      if (!stat.isFile()) return new Response('Not found', { status: 404 });
      const range = rangeFor(request.headers.get('range'), stat.size, stat.size || 1);
      if (!range) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${stat.size}` } });
      const item = store.items.find((entry) => entry.source === source);
      const extension = path.extname(source).slice(1).toLowerCase();
      const mime = item.kind === 'image' ? ({ jpg:'image/jpeg', jpeg:'image/jpeg', png:'image/png', gif:'image/gif', webp:'image/webp', bmp:'image/bmp', avif:'image/avif' }[extension] || 'application/octet-stream') : item.kind === 'audio' ? ({ mp3:'audio/mpeg', m4a:'audio/mp4', aac:'audio/aac', wav:'audio/wav', flac:'audio/flac', ogg:'audio/ogg', opus:'audio/ogg', wma:'audio/x-ms-wma', aiff:'audio/aiff', weba:'audio/webm' }[extension] || 'application/octet-stream') : ({ mp4:'video/mp4', m4v:'video/mp4', mov:'video/quicktime', webm:'video/webm', mkv:'video/x-matroska', avi:'video/x-msvideo', wmv:'video/x-ms-wmv', flv:'video/x-flv', mpeg:'video/mpeg', mpg:'video/mpeg', '3gp':'video/3gpp' }[extension] || 'application/octet-stream');
      const headers = { 'Content-Type': mime, 'Accept-Ranges': 'bytes', 'Content-Length': String(range.end - range.start + 1), 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' };
      if (range.partial) headers['Content-Range'] = `bytes ${range.start}-${range.end}/${stat.size}`;
      const body = stat.size ? Readable.toWeb(fs.createReadStream(source, { start: range.start, end: range.end })) : null;
      return new Response(body, { status: range.partial ? 206 : 200, headers });
    } catch (_) { return new Response('Not found', { status: 404 }); }
  });
  createWindow();
});

// Bind privileged operations to the app's own top-level renderer. Every player has its
// own dialog owner, compact bounds, web player, drag state and export job.
function registerWindowActions(owner, initial, initialBounds) {
  const handle = (method, operation) => bindHandler(owner, method, operation);
  let windowDrag;
  const bilibili = createBilibili({ dialog, getWindow: () => owner });
  const speedOutput = createSpeedOutput({ dialog, getWindow: () => owner, getItem: id => store.items.find(item => item.id === id),
    smokeDirectory: uiSmoke ? smokeDataDir : externalOpenSmoke && process.env.MEDIABUDS_SMOKE_OPEN_SECOND
      ? path.dirname(process.env.MEDIABUDS_SMOKE_OPEN_SECOND) : null });
  owner.on('blur', () => { windowDrag = null; });
  owner.on('closed', () => {
    photoEdits.delete(owner);
    bilibili.close();
    speedOutput.cancel().catch(() => {});
  });
  owner.webContents.on('render-process-gone', () => photoEdits.delete(owner));
  handle('editingPhoto', id => {
    if (!id) photoEdits.delete(owner);
    else if (store.items.some(item => item.id === id && item.kind === 'image')) photoEdits.set(owner, id);
    else throw new Error('图片不在媒体库中');
  });
  handle('initialMedia', () => initial);
  function openPlayers(kind, ids, listId) {
    const requests = planMediaWindows(store.items, ids, listId, kind);
    for (const request of requests) {
      createWindow({ ...request, kind, offset: playerWindows.size }, owner);
    }
    return requests.length;
  }
  handle('openPhotos', (ids, listId) => openPlayers('image', ids, listId));
  handle('openVideos', (ids, listId) => openPlayers('video', ids, listId));
  const pictureDialog = externalOpenSmoke ? {
    showSaveDialog: async (_window, options) => ({
      filePath: path.join(app.getPath('userData'), 'output' + path.extname(options.defaultPath))
    })
  } : dialog;
  require('./media-actions').registerMediaActions({
    handle, store, window: () => owner, dialog: pictureDialog, clipboard, ClipboardItem
  });
  handle('list', () => store.list());
  handle('bilibiliDetails', id => bilibili.details(id));
  handle('bilibiliPlayer', (url, login) => url || login ? bilibili.open(url, login === true) : bilibili.close());
  handle('bilibiliPlayerBounds', bounds => bilibili.size(bounds));
  handle('bilibiliAccount', () => bilibili.account());
  handle('bilibiliSignOut', () => bilibili.signOut());
  handle('bilibiliDownload', (id, part) => bilibili.download(id, part));
  handle('beginSpeedExport', (...args) => speedOutput.begin(...args));
  handle('appendSpeedExport', (...args) => speedOutput.append(...args));
  handle('finishSpeedExport', (...args) => speedOutput.finish(...args));
  handle('resolveBilibiliShortLink', (code) => {
    if (typeof code !== 'string' || !/^[A-Za-z0-9]{1,40}$/.test(code)) throw new Error('B 站短链接无效');
    return new Promise((resolve, reject) => {
      const request = net.request({ url: `https://b23.tv/${code}`, method: 'HEAD', redirect: 'manual' });
      const timeout = setTimeout(() => {
        reject(new Error('B 站短链接请求超时，请粘贴完整视频地址'));
        request.abort();
      }, 8000);
      request.once('redirect', (_status, _method, url) => {
        clearTimeout(timeout);
        resolve(url);
        request.abort();
      });
      request.once('response', (response) => {
        clearTimeout(timeout);
        response.resume();
        reject(new Error('B 站短链接没有返回视频地址'));
      });
      request.once('error', () => {
        clearTimeout(timeout);
        reject(new Error('无法访问 B 站短链接，请检查网络或复制完整视频地址'));
      });
      request.end();
    });
  });
  handle('associationInfo', () => ({
    available: associationGuide.available,
    welcome: !uiSmoke && !basicSmoke && !externalOpenSmoke && !initial && !pendingOpenPaths.size && associationGuide.needsWelcome()
  }));
  handle('loadDefaults', () => associationGuide.load());
  handle('applyDefaults', extensions => associationGuide.apply(owner, extensions));
  handle('finishDefaults', () => associationGuide.finish());
  let savedWindow;
  // At fractional DPI, getNormalBounds() can be a pixel larger than the
  // requested size. Reapply our last request until the user moves or resizes.
  let library = { requested: initialBounds, actual: owner.getNormalBounds() };
  let compactMode;
  const compactSizes = { image: [860, 580], audio: [520, 158], expanded: [520, 510] };
  handle('compactWindow', (mode, size) => {
    const win = owner;
    if (process.platform !== 'win32' || win.isDestroyed()) return;
    const video = mode === 'video';
    if (!video && (mode === compactMode || (mode !== null && !Object.hasOwn(compactSizes, mode)))) return;
    const bounds = win.isMinimized() ? win.getNormalBounds() : win.getBounds();
    const display = screen.getDisplayMatching(bounds);
    const area = windowArea(display);
    const fitted = video && fitVideoBounds(display, bounds, size);
    if (video && !fitted) return;
    const wasImage = compactMode === 'image';
    compactMode = mode;
    if (wasImage || mode === 'image') {
      win.setBackgroundMaterial(mode === 'image' ? 'acrylic' : 'none');
      win.setBackgroundColor(mode === 'image' ? '#00000000' : '#101318');
    }
    if (!mode) {
      if (!savedWindow) return;
      if (win.isMaximized()) win.unmaximize();
      const restoreArea = windowArea(screen.getDisplayMatching(savedWindow.bounds));
      win.setMinimumSize(Math.min(320, restoreArea.width), Math.min(300, restoreArea.height));
      const requested = centeredBounds(restoreArea, savedWindow.bounds, savedWindow.bounds);
      win.setBounds(requested);
      library = { requested, actual: win.getNormalBounds() };
      if (savedWindow.maximized) win.maximize();
      savedWindow = null;
      return;
    }
    const center = !savedWindow;
    if (center) {
      const normal = win.getNormalBounds();
      const unchanged = ['x', 'y', 'width', 'height'].every(key => normal[key] === library.actual[key]);
      savedWindow = { bounds: unchanged ? library.requested : normal, maximized: win.isMaximized() };
    }
    if (win.isMaximized()) win.unmaximize();
    win.setMinimumSize(Math.min(video ? 320 : 360, area.width), Math.min(mode === 'audio' ? 152 : 300, area.height));
    let target = fitted;
    if (video) {
      windowDrag = null;
    } else {
      const [w, h] = compactSizes[mode];
      const width = Math.min(w, area.width);
      const height = Math.min(h, area.height);
      const position = (axis, size, length) => Math.round(Math.max(area[axis], Math.min(area[axis] + area[size] - length,
        bounds[axis] + (center ? (bounds[size] - length) / 2 : 0))));
      target = { width, height, x: position('x', 'width', width), y: position('y', 'height', height) };
    }
    if (center && initial?.kind === mode) {
      const occupied = [...playerWindows].filter(peer => peer !== win && !peer.isDestroyed()).map(peer => peer.getBounds());
      Object.assign(target, windowPosition(area, target, initial.offset, occupied));
    }
    win.setBounds(target);
  });
  handle('lyrics', async id => {
    const source = store.pathFor(id);
    if (!source || !mediaExtensions.audio.includes(path.extname(source).slice(1).toLowerCase())) return '';
    const file = source.slice(0, -path.extname(source).length) + '.lrc';
    try {
      const stat = await fs.promises.lstat(file);
      if (stat.isFile() && stat.size <= 1024 * 1024) return await fs.promises.readFile(file, 'utf8');
    } catch (error) { if (error.code !== 'ENOENT') console.warn('Lyrics unavailable', error.code); }
    return '';
  });
  owner.webContents.ipc.handle('mediabuds:windowAction', (event, action) => {
    const window = BrowserWindow.fromWebContents(event.sender);
    if (!window || window !== owner || event.senderFrame !== event.sender.mainFrame) return;
    if (action === 'activate') activatePlayer(window);
    else if (action === 'minimize') window.minimize();
    else if (action === 'maximize') {
      if (window.isMaximized()) window.unmaximize();
      else window.maximize();
    } else if (action === 'close') window.close();
  });
  owner.webContents.ipc.on('mediabuds:videoWindowDrag', (event, phase, x, y) => {
    const window = owner;
    if (process.platform !== 'win32' || !window || event.sender !== window.webContents ||
        event.senderFrame !== event.sender.mainFrame) return;
    if (phase === 'end' || window.isFullScreen()) { windowDrag = null; return; }
    if (![x, y].every(value => Number.isFinite(value) && Math.abs(value) < 100000)) return;
    if (phase === 'start') {
      windowDrag = { window, x, y, bounds: window.getBounds() };
      return;
    }
    if (phase !== 'move' || windowDrag?.window !== window) return;
    if (window.isMaximized()) {
      const { bounds, x: anchorX, y: anchorY } = windowDrag;
      const normal = window.getNormalBounds();
      window.unmaximize();
      windowDrag = { window, x, y, bounds: {
        x: x - (anchorX - bounds.x) * normal.width / bounds.width,
        y: y - (anchorY - bounds.y) * normal.height / bounds.height
      } };
    }
    const start = windowDrag;
    window.setPosition(Math.round(start.bounds.x + x - start.x), Math.round(start.bounds.y + y - start.y));
  });
  handle('takePendingOpen', () => {
    if (owner !== mainWindow) return [];
    const sources = [...pendingOpenPaths];
    pendingOpenPaths.clear();
    return store.importForPlayback(sources);
  });
  handle('importFiles', async (language) => {
    const result = await dialog.showOpenDialog(owner, { properties: ['openFile', 'multiSelections'], filters: [{ name: language === 'en' ? 'Media files' : '媒体文件', extensions: Object.values(mediaExtensions).flat() }] });
    return result.canceled ? [] : store.importForPlayback(result.filePaths);
  });
  handle('importFolder', async () => {
    if (uiSmoke) {
      const collected = collectMedia(smokeMediaDir);
      return { items: store.import(collected.entries), folders: collected.folders, selected: true };
    }
    const result = await dialog.showOpenDialog(owner, { properties: ['openDirectory'] });
    if (result.canceled) return { items: [], folders: [], selected: false };
    const collected = collectMedia(result.filePaths[0]);
    return { items: store.import(collected.entries), folders: collected.folders, selected: true };
  });
  let revision;
  handle('getPlaylists', () => {
    revision = store.revision;
    return store.getPlaylists();
  });
  handle('savePlaylists', async value => {
    const lists = await store.savePlaylistsAtRevision(value, revision);
    if (!lists) {
      owner.webContents.send('mediabuds:library-changed');
      throw new Error('播放列表已在其他窗口更新，请重试');
    }
    revision = store.revision;
    return lists;
  });
  handle('remove', id => {
    if ([...photoEdits.values()].includes(id)) throw new Error('这张图片正在编辑，请先关闭编辑器');
    return store.remove(id);
  });
  handle('showInFolder', async id => {
    const source = store.pathFor(id);
    if (!source || !path.isAbsolute(source)) throw new Error('找不到该文件的原始位置');
    const stat = await fs.promises.stat(source).catch(() => null);
    if (!stat?.isFile()) throw new Error('无法访问原文件，请检查文件是否已移动、删除或所在设备已断开');
    if (!uiSmoke || process.env.MEDIABUDS_SMOKE_EXPLORER === '1') shell.showItemInFolder(source);
  });
  handle('mediaUrl', (id) => {
    if (!store.pathFor(id)) throw new Error('文件不存在');
    return `mediabuds://media/${encodeURIComponent(id)}`;
  });
  handle('exportConfig', async envelope => {
    const text = JSON.stringify(envelope) + '\n';
    if (envelope?.format !== 'mediabuds.encrypted-preferences' || Buffer.byteLength(text) > 98304)
      throw new Error('Invalid backup');
    const result = uiSmoke ? { filePath: path.join(smokeDataDir, 'MediaBuds-preferences.json') }
      : await dialog.showSaveDialog(owner, {
      defaultPath: 'MediaBuds-preferences.json', filters: [{ name: 'MediaBuds JSON', extensions: ['json'] }]
    });
    if (result.canceled || !result.filePath) return false;
    await fs.promises.writeFile(result.filePath, text, 'utf8');
    return true;
  });
  handle('importConfig', async () => {
    const result = uiSmoke ? { filePaths: [path.join(smokeDataDir, 'MediaBuds-preferences.json')] }
      : await dialog.showOpenDialog(owner, {
      properties: ['openFile'], filters: [{ name: 'MediaBuds JSON', extensions: ['json'] }]
    });
    if (result.canceled || !result.filePaths.length) return null;
    const file = result.filePaths[0];
    if ((await fs.promises.stat(file)).size > 98304) throw new Error('Backup too large');
    const bytes = await fs.promises.readFile(file);
    if (bytes.length > 98304) throw new Error('Backup too large');
    return JSON.parse(bytes.toString('utf8'));
  });
  handle('exportPlaylistFile', async (value, language) => {
    if (!value || value.format !== 'MediaBudsPlaylist' || value.version !== 1 || !Array.isArray(value.items) || value.items.length > 10000) throw new Error('播放列表数据无效');
    if (uiSmoke) {
      fs.writeFileSync(path.join(smokeDataDir, 'playlist.mbplaylist'), JSON.stringify(value), 'utf8');
      return true;
    }
    const name = String(value.name || '播放列表').replace(/[\\/:*?"<>|]/g, '_').slice(0, 60);
    const result = await dialog.showSaveDialog(owner, { defaultPath: `${name}.mbplaylist`, filters: [{ name: language === 'en' ? 'MediaBuds playlists' : 'MediaBuds 播放列表', extensions: ['mbplaylist'] }] });
    if (result.canceled || !result.filePath) return false;
    fs.writeFileSync(result.filePath, JSON.stringify(value, null, 2), 'utf8');
    return true;
  });
  handle('importPlaylistFile', async (language) => {
    if (uiSmoke) return JSON.parse(fs.readFileSync(path.join(smokeDataDir, 'playlist.mbplaylist'), 'utf8'));
    const result = await dialog.showOpenDialog(owner, { properties: ['openFile'], filters: [{ name: language === 'en' ? 'MediaBuds playlists' : 'MediaBuds 播放列表', extensions: ['mbplaylist', 'json'] }] });
    if (result.canceled || !result.filePaths.length) return null;
    if (fs.statSync(result.filePaths[0]).size > 4 * 1024 * 1024) throw new Error('播放列表文件过大');
    return JSON.parse(fs.readFileSync(result.filePaths[0], 'utf8'));
  });
}
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
app.on('quit', () => {
  if (smokeDataDir) {
    const cleanup = `const fs=require('node:fs');let attempts=0;function run(){try{fs.rmSync(process.argv[1],{recursive:true,force:true});}catch(error){if(++attempts<30)setTimeout(run,100);}}setTimeout(run,100);`;
    const child = spawn(process.execPath, ['-e', cleanup, smokeDataDir], {
      detached: true, stdio: 'ignore', windowsHide: true,
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }
    });
    child.unref();
  }
});
