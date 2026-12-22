const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { replaceFile } = require('./file-replace');

function outputName(name, extension) {
  const base = String(name).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').slice(0, 140).replace(/[. ]+$/, '');
  return `${base || 'MediaBuds'}.${extension}`;
}

async function writeOutput(destination, write) {
  const temporary = path.join(path.dirname(destination), `.${randomUUID()}.partial`);
  try {
    await write(temporary);
    await replaceFile(temporary, destination);
  } finally {
    await fs.promises.rm(temporary, { force: true }).catch(() => {});
  }
}

function createSpeedOutput({ dialog, getWindow, getItem, smokeDirectory }) {
  const formats = { audio: ['weba'], video: ['mp4', 'mov', 'mkv', 'webm'] };
  let job;

  async function cancel() {
    if (!job) return;
    const current = job;
    job = null;
    await current.file?.close().catch(() => {});
    if (current.temporary) await fs.promises.rm(current.temporary, { force: true }).catch(() => {});
  }

  return {
    async begin(id, rate, extension) {
      if (job) throw new Error('正在保存媒体文件');
      const item = getItem(id);
      if (!item || !formats[item.kind]?.includes(extension) || ![.5, .75, 1, 1.25, 1.5, 1.75, 2, 3].includes(rate))
        throw new Error('不支持所选的保存格式或播放速度');
      const current = { token: randomUUID(), video: item.kind === 'video', size: 0 };
      job = current;
      try {
        const name = outputName(`${path.parse(item.name).name} ${rate}x`, extension);
        const result = smokeDirectory
          ? { filePath: path.join(smokeDirectory, name) }
          : await dialog.showSaveDialog(getWindow(), { defaultPath: name, filters: [{ name: extension.toUpperCase(), extensions: [extension] }] });
        if (!result.filePath || current !== job) { if (job === current) await cancel(); return null; }
        if (path.extname(result.filePath).toLowerCase() !== '.' + extension)
          throw new Error('文件扩展名与所选格式不匹配');
        const [source, destination] = await Promise.all([
          fs.promises.stat(item.source),
          fs.promises.stat(result.filePath).catch(error => { if (error.code !== 'ENOENT') throw error; })
        ]);
        if (destination && destination.dev === source.dev && destination.ino === source.ino)
          throw new Error('请选择其他文件名，保留当前原文件');
        if (current !== job) return null;
        current.destination = result.filePath;
        current.temporary = path.join(path.dirname(result.filePath), `.${current.token}.partial`);
        current.file = await fs.promises.open(current.temporary, 'wx');
        if (current !== job) {
          await current.file.close();
          await fs.promises.rm(current.temporary, { force: true });
          return null;
        }
        return current.token;
      } catch (error) {
        if (current === job) await cancel();
        throw error;
      }
    },
    async append(token, value, position) {
      const current = job;
      if (current?.token !== token || !current?.file || current.finishing ||
          !(value instanceof ArrayBuffer) || value.byteLength > 16 * 1024 * 1024) throw new Error('导出数据无效');
      // Container indexes and duration fields are filled in after the last frame.
      const offset = position ?? current.size;
      if ((position != null && !current.video) || !Number.isSafeInteger(offset) || offset < 0 ||
          offset > current.size + 16 * 1024 * 1024) throw new Error('导出数据无效');
      const bytes = Buffer.from(value);
      let written = 0;
      while (written < bytes.length) {
        const result = await current.file.write(bytes, written, bytes.length - written, offset + written);
        if (!result.bytesWritten) throw new Error('无法写入媒体文件');
        written += result.bytesWritten;
      }
      current.size = Math.max(current.size, offset + written);
    },
    async finish(token, keep) {
      const current = job;
      if (!current || current.token !== token || current.finishing) return;
      if (!keep) { await cancel(); return; }
      current.finishing = true;
      try {
        if (!current.size) throw new Error('导出数据无效');
        await current.file.close();
        await replaceFile(current.temporary, current.destination);
        return true;
      } finally {
        if (job === current) await cancel();
      }
    },
    cancel
  };
}

module.exports = { outputName, writeOutput, createSpeedOutput };
