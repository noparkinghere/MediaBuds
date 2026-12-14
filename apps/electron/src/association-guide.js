const { app, BrowserWindow, ipcMain, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { mediaExtensions } = require('@mediabuds/core');
const { windowsDefaults, changes, chooseDefaults } = require('./windows-defaults');

const formats = new Set(Object.values(mediaExtensions).flat());

function installScope() {
  try {
    const scope = fs.readFileSync(path.join(process.resourcesPath, 'mediabuds-install-scope'), 'utf8').trim();
    if (scope === 'all' || scope === 'CurrentUser') return scope;
  } catch (error) {
    if (error.code !== 'ENOENT') console.warn('Unable to read installer scope', error.message);
  }
  return null;
}

function createAssociationGuide({ smoke = false } = {}) {
  const scope = smoke ? 'CurrentUser' : process.platform === 'win32' && app.isPackaged ? installScope() : null;
  const preferencesPath = path.join(app.getPath('userData'), 'association-guide.json');
  let guide;
  let initial;
  let simulated = ['mp4'];
  const readDefaults = () => smoke ? simulated : windowsDefaults(process.execPath);

  function readPreferences() {
    try {
      const saved = JSON.parse(fs.readFileSync(preferencesPath, 'utf8'));
      if (Array.isArray(saved.extensions)) return saved.extensions.filter((extension) => formats.has(extension));
    } catch (error) {
      if (error.code !== 'ENOENT') console.warn('Unable to read association guide preferences', error.message);
    }
    return null;
  }

  function open(parent) {
    if (!scope) return null;
    if (guide && !guide.isDestroyed()) {
      guide.focus();
      return guide;
    }
    guide = new BrowserWindow({
      parent, modal: true, show: false, title: 'MediaBuds · 默认打开方式',
      width: 720, height: 610, minWidth: 410, minHeight: 480,
      autoHideMenuBar: true, backgroundColor: '#101c20',
      icon: path.join(__dirname, '..', 'assets', 'app.png'),
      webPreferences: {
        preload: path.join(__dirname, 'association-preload.js'),
        contextIsolation: true, nodeIntegration: false, sandbox: true
      }
    });
    guide.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    guide.webContents.on('will-navigate', (event) => event.preventDefault());
    guide.once('ready-to-show', () => { if (!smoke) guide.show(); });
    guide.once('closed', () => { guide = null; });
    guide.loadFile(path.join(__dirname, 'onboarding', 'index.html')).catch((error) => {
      console.error('Unable to load association guide', error);
      guide?.destroy();
    });
    return guide;
  }

  function handle(method, operation) {
    ipcMain.handle(`mediabuds:guide-${method}`, async (event, ...args) => {
      if (!guide || event.sender !== guide.webContents) throw new Error('Invalid association guide request');
      return operation(...args);
    });
  }
  handle('load', async () => {
    initial = await readDefaults();
    return { formats: mediaExtensions, selected: initial };
  });
  handle('defaults', readDefaults);
  handle('settings', async (extensions) => {
    const owner = guide;
    validate(extensions);
    const current = await readDefaults();
    const { add, remove } = changes(initial, extensions, current);
    if (owner.isDestroyed()) return current;
    if (!add.length && !remove.length) {
      initial = current;
      return current;
    }
    if (smoke) {
      simulated = [...current, ...add];
      initial = simulated;
      return simulated;
    }
    const key = scope === 'all' ? 'registeredAppMachine' : 'registeredAppUser';
    const controller = new AbortController();
    const cancel = () => controller.abort();
    owner.once('closed', cancel);
    try {
      await shell.openExternal(`ms-settings:defaultapps?${key}=MediaBuds`);
      await chooseDefaults(add, controller.signal);
    } catch (error) {
      console.warn('Default app selection interrupted', error.code);
    } finally {
      owner.removeListener('closed', cancel);
    }
    const result = await readDefaults();
    if (!owner.isDestroyed()) {
      initial = result;
      if (!remove.length) owner.focus();
    }
    return result;
  });
  function validate(extensions) {
    if (!Array.isArray(extensions) || extensions.length > formats.size || extensions.some((extension) => !formats.has(extension)))
      throw new Error('文件格式选择无效');
  }
  function save(extensions) {
    validate(extensions);
    const temporary = `${preferencesPath}.tmp`;
    fs.writeFileSync(temporary, JSON.stringify({ extensions: [...new Set(extensions)] }), 'utf8');
    fs.renameSync(temporary, preferencesPath);
  }
  handle('finish', (extensions) => {
    save(extensions);
    guide.close();
  });

  return {
    available: Boolean(scope),
    needsWelcome: () => Boolean(scope) && readPreferences() === null,
    open,
    close: () => guide?.close()
  };
}

module.exports = { createAssociationGuide };
