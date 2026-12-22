import { window } from '@kit.ArkUI';
import webview from '@ohos.web.webview';
import deviceInfo from '@ohos.deviceInfo';
import http from '@ohos.net.http';
import picker from '@ohos.file.picker';
import fs from '@ohos.file.fs';
import preferences from '@ohos.data.preferences';
import cryptoFramework from '@ohos.security.cryptoFramework';
import util from '@ohos.util';
import pasteboard from '@ohos.pasteboard';
import { ExternalOpenState } from '../ExternalOpenState';
import { MediaOutput } from './MediaOutput';

interface MediaItem {
  id: string;
  name: string;
  kind: string;
  size: number;
  addedAt: string;
  storedName: string;
  sourceUri?: string;
  folderPath?: string;
}

interface Playlist {
  id: string;
  name: string;
  mediaIds: Array<string>;
  paths?: Record<string, string>;
  names?: Record<string, string>;
  folders?: Array<string>;
  treeVersion?: number;
}

interface PlaylistFile {
  format: string;
  version: number;
  name: string;
  items: Array<MediaItem>;
}

interface PendingDirectory {
  uri: string;
  folderPath: string;
}

interface FolderImport {
  items: Array<MediaItem>;
  folders: Array<string>;
  selected: boolean;
}

interface BridgeRequest {
  id: number;
  method: string;
  args: Array<string | Array<Playlist> | PlaylistFile>;
}

class NativeBridge {
  private callback: (message: string) => void;
  constructor(callback: (message: string) => void) { this.callback = callback; }
  invoke(message: string): void { this.callback(message); }
}

@Entry
@Component
struct SharedWeb {
  private controller: webview.WebviewController = new webview.WebviewController();
  private editingPhoto: boolean = false;
  private fullscreenHandler: FullScreenExitHandler | null = null;
  private fullscreenUpdate: Promise<void> = Promise.resolve();
  private bridge: NativeBridge = new NativeBridge((message: string) => this.handle(message));
  private data: preferences.Preferences | null = null;
  private items: Array<MediaItem> = [];
  private playlists: Array<Playlist> = [];
  private opening: Promise<void> | null = null;
  private mediaDir: string = '';
  private mediaOutput: MediaOutput | null = null;

  aboutToAppear(): void {
    this.opening = this.openLibrary();
    ExternalOpenState.onOpen = () => { this.controller.runJavaScript("window.dispatchEvent(new Event('mediabuds-external-open'))"); };
  }
  aboutToDisappear(): void {
    ExternalOpenState.onOpen = null;
    this.mediaOutput?.discard();
    this.mediaOutput = null;
  }

  private async openLibrary(): Promise<void> {
    const context = getContext(this);
    this.mediaDir = `${context.filesDir}/media`;
    if (!fs.listFileSync(context.filesDir).includes('media')) fs.mkdirSync(this.mediaDir);
    this.data = await preferences.getPreferences(context, 'mediabuds');
    const raw = String(await this.data.get('library', '[]'));
    this.items = JSON.parse(raw) as Array<MediaItem>;
    this.playlists = JSON.parse(String(await this.data.get('playlists', '[]'))) as Array<Playlist>;
  }

  private async persist(): Promise<void> {
    if (!this.data) throw new Error('媒体库尚未就绪');
    await this.data.put('library', JSON.stringify(this.items));
    await this.data.put('playlists', JSON.stringify(this.playlists));
    await this.data.flush();
  }

  private randomId(): string {
    return Array.from(cryptoFramework.createRandom().generateRandomSync(16).data)
      .map((byte: number) => byte.toString(16).padStart(2, '0')).join('');
  }

  private kindFor(name: string): string {
    const extension = name.includes('.') ? name.split('.').pop()?.toLowerCase() : '';
    if (['mp3','m4a','aac','wav','flac','ogg','opus','wma','aiff','weba'].includes(extension || '')) return 'audio';
    if (['mp4','m4v','mov','webm','mkv','avi','wmv','flv','mpeg','mpg','3gp'].includes(extension || '')) return 'video';
    if (['jpg','jpeg','png','gif','webp','bmp','avif'].includes(extension || '')) return 'image';
    return '';
  }

  private mimeFor(name: string, kind: string): string {
    const extension = name.split('.').pop()?.toLowerCase();
    switch (extension) {
      case 'mp3': return 'audio/mpeg';
      case 'm4a': return 'audio/mp4';
      case 'aac': return 'audio/aac';
      case 'wav': return 'audio/wav';
      case 'flac': return 'audio/flac';
      case 'ogg': case 'opus': return 'audio/ogg';
      case 'weba': return 'audio/webm';
      case 'webm': return 'video/webm';
      case 'mov': return 'video/quicktime';
      case 'mkv': return 'video/x-matroska';
      case 'avi': return 'video/x-msvideo';
      case 'jpg': case 'jpeg': return 'image/jpeg';
      case 'png': return 'image/png';
      case 'gif': return 'image/gif';
      case 'webp': return 'image/webp';
      case 'bmp': return 'image/bmp';
      case 'avif': return 'image/avif';
      default: return kind === 'audio' ? 'audio/mpeg' : 'video/mp4';
    }
  }

  private async importOne(uri: string, folderPath: string = '', displayName: string = ''): Promise<MediaItem | null> {
      const name = displayName || decodeURIComponent((uri.split('/').pop() || '媒体').split('?')[0]);
      const kind = this.kindFor(name);
      if (!kind) return null;
      const existing = this.items.find((item: MediaItem) => item.sourceUri === uri);
      if (existing) return { id: existing.id, name: existing.name, kind: existing.kind, size: existing.size,
        addedAt: existing.addedAt, storedName: existing.storedName, sourceUri: existing.sourceUri,
        folderPath };
      const id = this.randomId();
      const extension = name.split('.').pop()?.toLowerCase() || 'bin';
      const storedName = id + '.' + (/^[a-z0-9]{1,10}$/.test(extension) ? extension : 'bin');
      const destination = `${this.mediaDir}/${storedName}`;
      const input = fs.openSync(uri, fs.OpenMode.READ_ONLY);
      const output = fs.openSync(destination, fs.OpenMode.CREATE | fs.OpenMode.WRITE_ONLY);
      let size = 0;
      try {
        const buffer = new Uint8Array(65536);
        while (true) {
          const count = fs.readSync(input.fd, buffer.buffer);
          if (count <= 0) break;
          let offset = 0;
          while (offset < count) {
            const written = fs.writeSync(output.fd, buffer.slice(offset, count).buffer);
            if (written <= 0) throw new Error('媒体文件写入失败');
            offset += written;
          }
          size += count;
        }
      } catch (error) { fs.unlinkSync(destination); throw new Error(String(error)); }
      finally { fs.closeSync(input); fs.closeSync(output); }
      const item: MediaItem = { id, name, kind, size, storedName, sourceUri: uri, folderPath, addedAt: new Date().toISOString() };
      this.items.unshift(item);
      return item;
  }

  private async importFiles(): Promise<Array<MediaItem>> {
    const options: picker.DocumentSelectOptions = { maxSelectNumber: 30,
      fileSuffixFilters: ['媒体文件|.mp3,.m4a,.aac,.wav,.flac,.ogg,.opus,.wma,.aiff,.weba,.mp4,.m4v,.mov,.webm,.mkv,.avi,.wmv,.flv,.mpeg,.mpg,.3gp,.jpg,.jpeg,.png,.gif,.webp,.bmp,.avif'] };
    const uris = await new picker.DocumentViewPicker(getContext(this)).select(options);
    const added: Array<MediaItem> = [];
    for (const uri of uris) {
      const item = await this.importOne(uri);
      if (item) added.push(item);
    }
    if (added.length) await this.persist();
    return added;
  }

  private async importFolder(): Promise<FolderImport> {
    const options: picker.DocumentSelectOptions = { selectMode: picker.DocumentSelectMode.FOLDER, maxSelectNumber: 1 };
    const uris = await new picker.DocumentViewPicker(getContext(this)).select(options);
    const added: Array<MediaItem> = [];
    const folders: Array<string> = [];
    if (!uris.length) return { items: added, folders, selected: false };
    const pending: Array<PendingDirectory> = [{ uri: uris[0], folderPath: '' }];
    while (pending.length > 0) {
      const current = pending.pop();
      if (!current) continue;
      let directory = current.uri;
      let names: Array<string>;
      try { names = fs.listFileSync(directory); }
      catch (error) {
        if (!directory.startsWith('file://')) throw new Error(String(error));
        directory = decodeURIComponent(directory.slice(7));
        names = fs.listFileSync(directory);
      }
      for (const name of names.sort((a: string, b: string) => a.localeCompare(b, 'zh-CN', { numeric: true }))) {
        const uri = directory.startsWith('/') ? `${directory}/${name}` : `${directory}/${encodeURIComponent(name)}`;
        if (fs.lstatSync(uri).isDirectory()) {
          const childPath = current.folderPath ? `${current.folderPath}/${name}` : name;
          folders.push(childPath);
          pending.push({ uri, folderPath: childPath });
        }
        else {
          const item = await this.importOne(uri, current.folderPath);
          if (item) added.push(item);
        }
      }
    }
    if (added.length) await this.persist();
    return { items: added, folders, selected: true };
  }

  private async call(request: BridgeRequest): Promise<string> {
    const id = String(request.args[0]);
    switch (request.method) {
      case 'list': return JSON.stringify(this.items);
      case 'editingPhoto': {
        this.editingPhoto = id.length > 0;
        return 'true';
      }
      case 'onlinePlaybackAvailable': return 'true';
      case 'resolveBilibiliShortLink': return JSON.stringify(await this.resolveBilibiliShortLink(id));
      case 'bilibiliDetails': return await this.readBilibiliDetails(id);
      case 'takePendingOpen': {
        const uri = ExternalOpenState.pendingUri;
        const type = ExternalOpenState.pendingType;
        ExternalOpenState.pendingUri = '';
        ExternalOpenState.pendingType = '';
        if (!uri) return '[]';
        const candidate = decodeURIComponent((uri.split('/').pop() || '媒体').split('?')[0]);
        const suffix: Record<string, string> = {
          'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp',
          'image/bmp': 'bmp', 'image/avif': 'avif', 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a',
          'audio/wav': 'wav', 'video/mp4': 'mp4', 'video/webm': 'webm'
        };
        const name = this.kindFor(candidate) ? candidate : `${candidate}.${suffix[type] || ''}`;
        const item = await this.importOne(uri, '', name);
        if (!item) return '[]';
        await this.persist();
        return JSON.stringify([item]);
      }
      case 'importFiles': return JSON.stringify(await this.importFiles());
      case 'importFolder': return JSON.stringify(await this.importFolder());
      case 'getPlaylists': return JSON.stringify(this.playlists);
      case 'savePlaylists': {
        const incoming = request.args[0] as Array<Playlist>;
        if (!Array.isArray(incoming) || incoming.length > 200) throw new Error('播放列表数据无效');
        const ids = new Set(this.items.map((item: MediaItem) => item.id));
        this.playlists = incoming.map((list: Playlist): Playlist => {
          const mediaIds = list.mediaIds.filter((mediaId: string) => ids.has(mediaId));
          const paths: Record<string, string> = {};
          const names: Record<string, string> = {};
          mediaIds.forEach((mediaId: string) => { paths[mediaId] = String(list.paths?.[mediaId] || '').slice(0, 1000); });
          mediaIds.forEach((mediaId: string) => {
            const displayName = String(list.names?.[mediaId] || '').slice(0, 240);
            if (displayName) names[mediaId] = displayName;
          });
          const folders = (list.folders || []).filter((folder: string) => typeof folder === 'string')
            .map((folder: string) => folder.slice(0, 1000));
          return { id: String(list.id).slice(0, 80), name: String(list.name).trim().slice(0, 60), mediaIds, paths,
            names, folders, treeVersion: list.treeVersion === 2 ? 2 : 1 };
        });
        await this.persist();
        return JSON.stringify(this.playlists);
      }
      case 'remove': {
        const index = this.items.findIndex((item: MediaItem) => item.id === id);
        if (index < 0) return 'false';
        const item = this.items[index];
        this.items.splice(index, 1);
        this.playlists.forEach((list: Playlist) => {
          list.mediaIds = list.mediaIds.filter((mediaId: string) => mediaId !== id);
          const paths: Record<string, string> = {};
          const names: Record<string, string> = {};
          list.mediaIds.forEach((mediaId: string) => { paths[mediaId] = String(list.paths?.[mediaId] || ''); });
          list.mediaIds.forEach((mediaId: string) => {
            const displayName = String(list.names?.[mediaId] || '');
            if (displayName) names[mediaId] = displayName;
          });
          list.paths = paths;
          list.names = names;
        });
        await this.persist();
        try { fs.unlinkSync(`${this.mediaDir}/${item.storedName}`); } catch (_) {}
        return 'true';
      }
      case 'mediaUrl': {
        if (!this.items.some((item: MediaItem) => item.id === id)) throw new Error('文件不存在');
        return JSON.stringify(`https://mediabuds.local/media/${id}`);
      }
      case 'copyText': {
        if (!id.length || id.length > 1024 * 1024) throw new Error('文本为空或过长');
        await pasteboard.getSystemPasteboard().setData(pasteboard.createData(pasteboard.MIMETYPE_TEXT_PLAIN, id));
        return 'true';
      }
      case 'beginPicture':
      case 'beginSpeedExport': {
        if (this.mediaOutput) throw new Error('正在保存媒体文件');
        const item = this.items.find((entry: MediaItem) => entry.id === id);
        if (!item) throw new Error('文件不存在');
        this.mediaOutput = new MediaOutput(getContext(this).cacheDir, this.randomId(), item.name,
          item.sourceUri || '', item.kind, Number(request.args[1]), String(request.args[2]),
          request.method === 'beginPicture' ? String(request.args[1]) : '');
        return JSON.stringify(this.mediaOutput.token);
      }
      case 'appendOutput': {
        if (!this.mediaOutput || this.mediaOutput.token !== id) throw new Error('导出数据无效');
        this.mediaOutput.append(String(request.args[1]), Number(request.args[2]));
        return 'true';
      }
      case 'finishOutput': {
        const current = this.mediaOutput;
        if (!current || current.token !== id) return 'false';
        try { return String(String(request.args[1]) === 'true' && await current.save(getContext(this))); }
        finally { current.discard(); this.mediaOutput = null; }
      }
      case 'exportConfig':
      case 'exportPlaylistFile': {
        const config = request.method === 'exportConfig';
        const value = request.args[0] as PlaylistFile;
        const text = JSON.stringify(value);
        if (config) {
          if (String(value.format) !== 'mediabuds.encrypted-preferences' || text.length > 98304) throw new Error('Invalid backup');
        } else if (value.format !== 'MediaBudsPlaylist' || value.version !== 1 || !Array.isArray(value.items) || text.length > 4 * 1024 * 1024) throw new Error('播放列表数据无效');
        const safeName = String(value.name || '播放列表').replace(/[\\/:*?"<>|]/g, '_').slice(0, 60);
        const uris = await new picker.DocumentViewPicker(getContext(this)).save({ newFileNames: [config ? 'MediaBuds-preferences.json' : `${safeName}.mbplaylist`] });
        if (!uris.length) return 'false';
        const file = fs.openSync(uris[0], fs.OpenMode.WRITE_ONLY | fs.OpenMode.TRUNC);
        try {
          const bytes = new util.TextEncoder().encodeInto(text);
          let offset = 0;
          while (offset < bytes.length) {
            const written = fs.writeSync(file.fd, bytes.slice(offset).buffer);
            if (written <= 0) throw new Error('播放列表写入失败');
            offset += written;
          }
        } finally { fs.closeSync(file); }
        return 'true';
      }
      case 'importLyrics':
      case 'importConfig':
      case 'importPlaylistFile': {
        const config = request.method === 'importConfig';
        const lyrics = request.method === 'importLyrics';
        const uris = await new picker.DocumentViewPicker(getContext(this)).select({ maxSelectNumber: 1,
          fileSuffixFilters: [lyrics ? 'LRC|.lrc,.txt' : config ? 'MediaBuds|.json' : 'MediaBuds 播放列表|.mbplaylist,.json'] });
        if (!uris.length) return 'null';
        const file = fs.openSync(uris[0], fs.OpenMode.READ_ONLY);
        const chunks: Array<Uint8Array> = [];
        let total = 0;
        try {
          const chunk = new Uint8Array(8192);
          while (true) {
            const count = fs.readSync(file.fd, chunk.buffer);
            if (count <= 0) break;
            total += count;
            if (lyrics && total > 1024 * 1024) throw new Error('歌词文件不能超过 1 MB');
            if (total > (config ? 98304 : 4 * 1024 * 1024)) throw new Error('播放列表文件过大');
            chunks.push(chunk.slice(0, count));
          }
        } finally { fs.closeSync(file); }
        const bytes = new Uint8Array(total);
        let offset = 0;
        chunks.forEach((chunk: Uint8Array) => { bytes.set(chunk, offset); offset += chunk.length; });
        const content = new util.TextDecoder('utf-8').decode(bytes);
        if (lyrics) return JSON.stringify(content);
        return JSON.stringify(JSON.parse(content));
      }
      default: throw new Error('未知接口');
    }
  }

  private async readBilibiliDetails(id: string): Promise<string> {
    let endpoint: string;
    if (/^BV[0-9A-Za-z]{10}$/.test(id)) endpoint = '/x/web-interface/view?bvid=' + id;
    else if (/^av[1-9][0-9]{0,15}$/.test(id)) endpoint = '/x/web-interface/view?aid=' + id.slice(2);
    else if (/^ep[1-9][0-9]{0,15}$/.test(id)) endpoint = '/pgc/view/web/season?ep_id=' + id.slice(2);
    else if (/^ss[1-9][0-9]{0,15}$/.test(id)) endpoint = '/pgc/view/web/season?season_id=' + id.slice(2);
    else throw new Error('B 站视频标识无效');
    const request = http.createHttp();
    try {
      const result = await request.request('https://api.bilibili.com' + endpoint, {
        method: http.RequestMethod.GET, connectTimeout: 5000, readTimeout: 5000,
        header: { Referer: 'https://www.bilibili.com/' }, expectDataType: http.HttpDataType.STRING,
        maxLimit: 4 * 1024 * 1024
      });
      if (result.responseCode !== 200 || typeof result.result !== 'string') throw new Error('B 站未返回分集信息');
      return JSON.stringify(JSON.parse(result.result));
    } finally { request.destroy(); }
  }

  private async resolveBilibiliShortLink(code: string): Promise<string> {
    if (!/^[A-Za-z0-9]{1,40}$/.test(code)) throw new Error('B 站短链接无效');
    if (deviceInfo.sdkApiVersion < 23) throw new Error('此鸿蒙版本请粘贴 B 站完整视频地址');
    const request = http.createHttp();
    let location = '';
    request.on('headersReceive', (headers: object) => {
      const values = headers as Record<string, string>;
      const key = Object.keys(values).find((name: string) => name.toLowerCase() === 'location');
      if (key) location = values[key];
    });
    try {
      await request.request(`https://b23.tv/${code}`, {
        method: http.RequestMethod.HEAD, connectTimeout: 5000, readTimeout: 5000,
        usingCache: false, maxRedirects: 0
      });
    } catch (_) {
      // The HTTP client reports the Location header before rejecting the redirect.
    } finally {
      request.destroy();
    }
    if (!location) throw new Error('无法解析 B 站短链接，请粘贴完整视频地址');
    return location;
  }

  private async handle(message: string): Promise<void> {
    let id = 0;
    try {
      const request = JSON.parse(message) as BridgeRequest;
      id = request.id;
      if (this.opening) await this.opening;
      const result = await this.call(request);
      await this.controller.runJavaScript(`window.__mediaBudsResolve(${id},${result},null)`);
    } catch (error) {
      await this.controller.runJavaScript(`window.__mediaBudsResolve(${id},null,${JSON.stringify(String(error))})`);
    }
  }

  private mediaResponse(event: OnInterceptRequestEvent): WebResourceResponse | null {
    const request = event.request;
    const url = request.getRequestUrl();
    const response = new WebResourceResponse();
    if (!url.startsWith('https://mediabuds.local/media/')) {
      if (!request.isMainFrame() && url.startsWith('https://')) return null;
      if (!url.startsWith('resource://rawfile/ui/')) {
        response.setResponseCode(404);
        response.setResponseData('');
        return response;
      }
      if (url.endsWith('/ui/index.html')) {
        response.setResponseData($rawfile('ui/index.html'));
        response.setResponseMimeType('text/html');
      } else if (url.endsWith('/ui/style.css')) {
        response.setResponseData($rawfile('ui/style.css'));
        response.setResponseMimeType('text/css');
      } else if (url.endsWith('/ui/media-tools.css')) {
        response.setResponseData($rawfile('ui/media-tools.css'));
        response.setResponseMimeType('text/css');
      } else if (url.endsWith('/ui/media-views.css')) {
        response.setResponseData($rawfile('ui/media-views.css'));
        response.setResponseMimeType('text/css');
      } else if (url.endsWith('/ui/app-icon.png')) {
        response.setResponseData($rawfile('ui/app-icon.png'));
        response.setResponseMimeType('image/png');
      } else if (url.endsWith('/ui/mobile-bridge.js')) {
        response.setResponseData($rawfile('ui/mobile-bridge.js'));
        response.setResponseMimeType('application/javascript');
      } else if (url.endsWith('/ui/media-tags.js') || url.endsWith('/ui/media-tools.js') ||
        url.endsWith('/ui/music-tools.js') || url.endsWith('/ui/photo-tools.js') ||
        url.endsWith('/ui/photo-graphics.js') || url.endsWith('/ui/photo-editor.js') ||
        url.endsWith('/ui/portable.js') || url.endsWith('/ui/preferences.js') ||
        url.endsWith('/ui/settings.js') || url.endsWith('/ui/i18n.js') || url.endsWith('/ui/media-transport.js') ||
        url.endsWith('/ui/mediabunny.worker.js') ||
        url.endsWith('/ui/video-index.js') || url.endsWith('/ui/video-step.js') || url.endsWith('/ui/video-view.js') ||
        url.endsWith('/ui/audio-view.js') || url.endsWith('/ui/image-view.js') || url.endsWith('/ui/bilibili.js') ||
        url.endsWith('/ui/online-view.js') || url.endsWith('/ui/speed-export.js')) {
        response.setResponseData($rawfile('ui/' + url.substring(url.lastIndexOf('/') + 1)));
        response.setResponseMimeType('application/javascript');
      } else if (url.endsWith('/ui/app.js')) {
        response.setResponseData($rawfile('ui/app.js'));
        response.setResponseMimeType('application/javascript');
      } else {
        response.setResponseCode(404);
        response.setResponseData('');
      }
      return response;
    }
    try {
      const parts = url.split('?segment=');
      const segment = parts.length === 2 ? parts[1] : '';
      const id = parts[0].split('/').pop() || '';
      const item = this.items.find((entry: MediaItem) => entry.id === id);
      if (!item) throw new Error('文件不存在');
      const rangeHeader = segment ? 'bytes=' + segment : request.getRequestHeader().find((header: Header) => header.headerKey.toLowerCase() === 'range')?.headerValue || '';
      let start = 0;
      let end = item.size - 1;
      let partial = false;
      if (rangeHeader) {
        const match = /^bytes=(\d+)-(\d*)$/.exec(rangeHeader);
        if (!match) throw new Error('无效范围');
        start = Number(match[1]);
        if (match[2]) end = Math.min(end, Number(match[2]));
        if (start >= item.size || end < start) throw new Error('无效范围');
        partial = true;
      }
      end = Math.min(end, start + (item.kind === 'image' ? item.size : 2 * 1024 * 1024) - 1);
      if (end < item.size - 1) partial = true;
      if (segment) {
        if (end - start >= 2 * 1024 * 1024) throw new Error('无效范围');
        partial = false;
      }
      const file = fs.openSync(`${this.mediaDir}/${item.storedName}`, fs.OpenMode.READ_ONLY);
      let content: Uint8Array;
      try {
        content = new Uint8Array(end - start + 1);
        const count = fs.readSync(file.fd, content.buffer, { offset: start, length: content.length });
        if (count !== content.length) content = content.slice(0, count);
      } finally { fs.closeSync(file); }
      response.setResponseData(content.buffer);
      response.setResponseMimeType(this.mimeFor(item.name, item.kind));
      response.setResponseCode(partial ? 206 : 200);
      response.setReasonMessage(partial ? 'Partial Content' : 'OK');
      const origin = request.getRequestHeader().find((header: Header) => header.headerKey.toLowerCase() === 'origin')?.headerValue;
      const headers: Array<Header> = [{ headerKey: 'Accept-Ranges', headerValue: 'bytes' },
        { headerKey: 'Content-Length', headerValue: String(content.length) },
        { headerKey: 'Access-Control-Allow-Origin', headerValue: origin === 'resource://rawfile' ? origin : 'null' },
        { headerKey: 'Cache-Control', headerValue: 'no-store' }];
      if (partial) headers.push({ headerKey: 'Content-Range', headerValue: `bytes ${start}-${start + content.length - 1}/${item.size}` });
      response.setResponseHeader(headers);
      return response;
    } catch (_) {
      response.setResponseCode(404);
      response.setReasonMessage('Not Found');
      response.setResponseData('');
      response.setResponseMimeType('text/plain');
      return response;
    }
  }

  onBackPress(): boolean {
    if (this.editingPhoto) {
      this.controller.runJavaScript(
        "Array.from(document.querySelectorAll('dialog.media-tool[open]')).pop()?.querySelector('.tool-close')?.click()"
      ).catch(() => { this.editingPhoto = false; });
      return true;
    }
    if (!this.fullscreenHandler) return false;
    this.fullscreenHandler.exitFullScreen();
    return true;
  }

  private updateFullscreen(handler: FullScreenExitHandler | null): void {
    this.fullscreenHandler = handler;
    this.fullscreenUpdate = this.fullscreenUpdate.then(async () => {
      const context = this.getUIContext().getHostContext();
      if (!context) return;
      const mainWindow = await window.getLastWindow(context);
      await mainWindow.setWindowSystemBarEnable(this.fullscreenHandler ? [] : ['status', 'navigation']);
    }).catch((error: Error) => { console.warn(`无法更新全屏系统栏：${error.message}`); });
  }

  build() {
    Column() {
      Web({ src: $rawfile('ui/index.html'), controller: this.controller })
        .javaScriptAccess(true)
        .domStorageAccess(true)
        .mediaPlayGestureAccess(false)
        .javaScriptProxy({
          object: this.bridge, name: 'MediaBudsNative', methodList: ['invoke'], controller: this.controller,
          permission: '{"javascriptProxyPermission":{"urlPermissionList":[{"scheme":"resource","host":"rawfile","port":"","path":"/ui/index.html"}]}}'
        })
        .onInterceptRequest((event: OnInterceptRequestEvent) => this.mediaResponse(event))
        .onFullScreenEnter((event) => { this.updateFullscreen(event.handler); })
        .onFullScreenExit(() => { this.updateFullscreen(null); })
        .width('100%').height('100%')
    }.width('100%').height('100%')
  }
}
