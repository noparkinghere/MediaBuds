const fs = require('node:fs/promises');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { mediaKind } = require('@mediabuds/core');

function pictureBytes(extension, data) {
  if (!(data instanceof ArrayBuffer) || data.byteLength < 16 || data.byteLength > 64 * 1024 * 1024)
    throw new Error('图片内容无效或超过 64 MB');
  const bytes = Buffer.from(data);
  const valid = extension === 'png' ? bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a'
    : extension === 'jpg' ? bytes.readUIntBE(0, 3) === 0xffd8ff
    : extension === 'bmp' ? bytes.length >= 54 && bytes.readUInt16LE(0) === 0x4d42 &&
      bytes.readUInt32LE(2) === bytes.length && bytes.readUInt32LE(10) === 54 && bytes.readUInt16LE(28) === 24
    : extension === 'webp' && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP';
  if (!valid) throw new Error('图片格式不匹配');
  return bytes;
}

// Only registered media IDs can address local files. Save destinations are picked by the user.
function registerMediaActions({ handle, store, window, dialog, clipboard, ClipboardItem }) {
  async function original(id) {
    const source = store.pathFor(id);
    if (!source || !path.isAbsolute(source)) throw new Error('找不到该文件的原始位置');
    const stat = await fs.stat(source).catch(() => null);
    if (!stat?.isFile()) throw new Error('无法访问原文件，请检查文件是否已移动、删除或所在设备已断开');
    return { source, stat };
  }
  async function save(source, extension, bytes, language) {
    const { dir, name } = path.parse(source);
    const en = language === 'en';
    const result = await dialog.showSaveDialog(window(), {
      title: en ? 'Save a copy' : '另存副本',
      defaultPath: path.join(dir, name + (en ? ' - Copy.' : ' - 副本.') + extension),
      filters: [{ name: extension.toUpperCase(), extensions: [extension] }]
    });
    if (result.canceled || !result.filePath) return false;
    const target = result.filePath;
    if (path.extname(target).toLowerCase() !== '.' + extension || path.basename(target).includes(':'))
      throw new Error('图片格式不匹配');
    try {
      if (bytes) await fs.writeFile(target, bytes, { flag: 'wx' });
      else await fs.copyFile(source, target, fs.constants.COPYFILE_EXCL);
    } catch (error) {
      if (error.code === 'EEXIST') throw new Error('文件已存在，请选择新文件名');
      throw error;
    }
    return true;
  }
  async function copy(type, data) {
    try {
      if (type === 'text/plain') await clipboard.writeText(data);
      else await clipboard.write([new ClipboardItem({ [type]: data })]);
      if (await clipboard.has(type)) return true;
    } catch { /* Busy or unavailable system clipboard. */ }
    throw new Error('无法写入系统剪贴板，请稍后重试');
  }
  handle('copyText', async text => {
    if (typeof text !== 'string' || !text.length || text.length > 1024 * 1024) throw new Error('文本为空或过长');
    return copy('text/plain', text);
  });
  handle('mediaFile', async (id, action, language) => {
    const { source, stat } = await original(id);
    switch (action) {
      case 'details': return { size: stat.size, modified: stat.mtimeMs, folder: path.dirname(source) };
      case 'path': return copy('text/plain', source);
      case 'file': return copy('text/uri-list', pathToFileURL(source).href);
      case 'original':
        if (mediaKind(source) === 'image') return save(source, path.extname(source).slice(1).toLowerCase(), null, language);
        break;
      case 'siblings': {
        if (mediaKind(source) !== 'image') break;
        const dir = path.dirname(source);
        const entries = await fs.readdir(dir, { withFileTypes: true });
        const photos = entries.filter(entry => entry.isFile() && mediaKind(entry.name) === 'image')
          .map(entry => path.join(dir, entry.name));
        return store.import(photos);
      }
    }
    throw new Error('不支持的操作');
  });
  handle('putPicture', async (id, action, extension, data, language) => {
    const source = store.pathFor(id);
    if (!source) throw new Error('找不到该文件的原始位置');
    const bytes = pictureBytes(extension, data);
    if (action === 'copy' && extension === 'png') {
      return copy('image/png', new Blob([bytes], { type: 'image/png' }));
    }
    if (action === 'save') return save(source, extension, bytes, language);
    throw new Error('不支持的操作');
  });
}
module.exports = { registerMediaActions, pictureBytes };
