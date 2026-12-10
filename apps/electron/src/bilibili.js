const { WebContentsView, net, session } = require('electron');
const fs = require('node:fs');
const { pipeline } = require('node:stream/promises');
const { outputName, writeOutput } = require('./media-output');

const loginUrl = 'https://passport.bilibili.com/login';
const apiOrigin = 'https://api.bilibili.com';
const loginHosts = new Set(['passport.bilibili.com', 'account.bilibili.com', 'www.bilibili.com']);
const mirrorHosts = new Set(['upos-hz-mirrorakam.akamaized.net', 'upos-sz-mirrorakam.akamaized.net']);
const headers = { Referer: 'https://www.bilibili.com/' };

function urlFor(id, { videoOnly = false } = {}) {
  if (typeof id !== 'string') throw new Error('B 站视频标识无效');
  if (/^BV[0-9A-Za-z]{10}$/.test(id)) return { video: { bvid: id } };
  if (/^av[1-9]\d{0,15}$/.test(id)) return { video: { aid: id.slice(2) } };
  if (!videoOnly && /^(ep|ss)[1-9]\d{0,15}$/.test(id))
    return { season: { [id.startsWith('ep') ? 'ep_id' : 'season_id']: id.slice(2) } };
  throw new Error('B 站视频标识无效');
}

function allowedPlayer(url) {
  return (url.origin === 'https://player.bilibili.com' && url.pathname === '/player.html') ||
    (url.origin === 'https://www.bilibili.com' && url.pathname === '/blackboard/webplayer/mbplayer.html');
}

function allowedDownload(url) {
  return url?.protocol === 'https:' && !url.port && !url.username && !url.password &&
    (mirrorHosts.has(url.hostname) || /^(?:[a-z0-9-]+\.)*bilivideo\.(?:com|cn)$/.test(url.hostname));
}

function downloadResponse(url, signal) {
  if (!allowedDownload(url)) throw new Error('B 站下载地址无效');
  return new Promise((resolve, reject) => {
    const request = net.request({ url: url.href, redirect: 'manual', useSessionCookies: false });
    let redirects = 0;
    const abort = () => request.abort();
    request.setHeader('Referer', headers.Referer);
    request.on('redirect', (_status, _method, destination) => {
      if (++redirects <= 4 && allowedDownload(URL.parse(destination))) request.followRedirect();
      else {
        reject(new Error('B 站返回的下载跳转地址无效'));
        request.abort();
      }
    });
    request.once('response', resolve);
    request.once('error', reject);
    request.once('abort', () => reject(new Error('B 站下载请求已中断')));
    request.once('close', () => signal.removeEventListener('abort', abort));
    signal.addEventListener('abort', abort, { once: true });
    request.end();
  });
}

async function saveBilibiliFile(addresses, destination) {
  const signal = AbortSignal.timeout(15 * 60 * 1000);
  let failed;
  for (const address of addresses) {
    if (signal.aborted) break;
    try {
      const response = await downloadResponse(address, signal);
      if (response.statusCode !== 200 || !/^(video\/mp4|application\/octet-stream)(?:;|$)/i.test(response.headers['content-type'] || '')) {
        response.destroy();
        throw new Error('B 站文件服务器未返回 MP4 视频');
      }
      await writeOutput(destination, temporary => pipeline(response, fs.createWriteStream(temporary, { flags: 'wx' }), { signal }));
      return;
    } catch (error) { failed = error; }
  }
  throw failed || new Error('无法连接 B 站下载服务器');
}

function createBilibili({ dialog, getWindow }) {
  const profile = session.fromPartition('persist:mediabuds-bilibili');
  profile.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  profile.setPermissionCheckHandler(() => false);
  profile.on('will-download', event => event.preventDefault());
  let view;
  let bounds;
  let downloading = false;

  async function json(path, parameters, authenticated = true) {
    const address = new URL(path, apiOrigin);
    address.search = new URLSearchParams(parameters);
    const response = await profile.fetch(address.href, {
      headers, credentials: authenticated ? 'include' : 'omit', redirect: 'error', signal: AbortSignal.timeout(8000)
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error(`B 站请求失败（HTTP ${response.status}）`);
    }
    return response.json();
  }

  function size(rectangle) {
    bounds = rectangle;
    if (!view) return;
    const window = getWindow();
    const { width, height } = window.getContentBounds();
    const scale = window.webContents.getZoomFactor();
    let visible = false;
    const valid = rectangle && ['x', 'y', 'width', 'height'].every(key => Number.isFinite(rectangle[key]));
    if (valid) {
      const x = Math.min(width, Math.max(0, Math.round(rectangle.x * scale)));
      const y = Math.min(height, Math.max(0, Math.round(rectangle.y * scale)));
      const w = Math.min(width - x, Math.max(0, Math.round(rectangle.width * scale)));
      const h = Math.min(height - y, Math.max(0, Math.round(rectangle.height * scale)));
      view.setBounds({ x, y, width: w, height: h });
      visible = w > 0 && h > 0;
    }
    view.setVisible(visible);
  }

  function close() {
    if (!view) return;
    const window = getWindow();
    if (window && !window.isDestroyed()) window.contentView.removeChildView(view);
    view.webContents.close();
    view = null;
    bounds = null;
  }

  async function open(address, login) {
    const url = new URL(login ? loginUrl : address);
    if (!login && (!allowedPlayer(url) || url.username || url.password)) throw new Error('B 站播放器地址无效');
    const window = getWindow();
    if (!window) return;
    if (!view) {
      view = new WebContentsView({ webPreferences: {
        session: profile, sandbox: true, contextIsolation: true, nodeIntegration: false,
        autoplayPolicy: 'no-user-gesture-required'
      } });
      view.setBackgroundColor('#11181b');
      view.setVisible(false);
      const contents = view.webContents;
      contents.setWindowOpenHandler(() => ({ action: 'deny' }));
      const guard = (event, legacyUrl) => {
        if (event.isMainFrame === false) return;
        try {
          const navigating = new URL(event.url || legacyUrl);
          if (navigating.protocol === 'https:' && !navigating.port &&
              (allowedPlayer(navigating) || (contents.bilibiliLogin && loginHosts.has(navigating.hostname)))) return;
        } catch (_) { /* Reject unsupported navigation targets. */ }
        event.preventDefault();
      };
      contents.on('will-navigate', guard);
      contents.on('will-redirect', guard);
      window.contentView.addChildView(view);
      size(bounds);
    }
    view.webContents.bilibiliLogin = login;
    try { await view.webContents.loadURL(url.href); }
    catch (error) { if (error.code !== 'ERR_ABORTED') throw new Error('无法加载 B 站页面，请检查网络'); }
  }

  return {
    open, size, close,
    async details(id) {
      const target = urlFor(id);
      return target.video ? json('/x/web-interface/view', target.video) : json('/pgc/view/web/season', target.season);
    },
    async account() {
      const value = await json('/x/web-interface/nav');
      return value.code === 0 && value.data?.isLogin ? String(value.data.uname).slice(0, 80) : '';
    },
    async signOut() {
      await profile.clearStorageData({
        storages: ['cookies', 'localstorage', 'indexdb', 'serviceworkers', 'cachestorage']
      });
    },
    async download(id, part) {
      const { video } = urlFor(id, { videoOnly: true });
      if (!Number.isSafeInteger(part) || part < 1) throw new Error('B 站分 P 无效');
      if (downloading) throw new Error('正在下载另一个视频');
      downloading = true;
      try {
        const metadata = await json('/x/web-interface/view', video, false);
        const data = metadata.code === 0 && metadata.data;
        const page = data && data.pages?.find(entry => entry.page === part);
        if (!page?.cid || data.rights?.download !== 1 || data.rights?.ugc_pay || data.rights?.pay || data.rights?.movie)
          throw new Error('B 站未提供当前分集的下载权限');
        const play = await json('/x/player/playurl', { ...video, cid: page.cid, qn: 64, fnval: 1 }, false);
        const result = play.code === 0 && play.data;
        const file = result?.durl?.length === 1 && result.durl[0];
        if (!file?.url || !result.format?.includes('mp4') || result.is_preview || result.drm_tech_type)
          throw new Error('B 站未提供可保存的完整 MP4 文件');
        const backups = Array.isArray(file.backup_url) ? file.backup_url : [];
        const addresses = [...new Set([file.url, ...backups])].map(address => URL.parse(address)).filter(allowedDownload).slice(0, 8);
        if (!addresses.length) throw new Error('B 站未提供可用的下载服务器');
        const name = outputName(data.pages.length > 1 ? `${data.title} - ${page.part}` : data.title, 'mp4');
        const save = await dialog.showSaveDialog(getWindow(), { defaultPath: name, filters: [{ name: 'MP4', extensions: ['mp4'] }] });
        if (save.canceled || !save.filePath) return false;
        await saveBilibiliFile(addresses, save.filePath);
        return true;
      } finally { downloading = false; }
    }
  };
}

module.exports = { createBilibili };
