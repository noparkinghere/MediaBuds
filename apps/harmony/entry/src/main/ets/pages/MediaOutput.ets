import { common } from '@kit.AbilityKit';
import fs from '@ohos.file.fs';
import picker from '@ohos.file.picker';
import util from '@ohos.util';
import image from '@ohos.multimedia.image';
import pasteboard from '@ohos.pasteboard';

export class MediaOutput {
  readonly token: string;
  private readonly temporary: string;
  private readonly source: string;
  private readonly name: string;
  private readonly output: fs.File;
  private closed: boolean = false;
  private picture: boolean = false;
  private readonly video: boolean;
  private clipboard: boolean = false;
  private size: number = 0;

  constructor(cache: string, token: string, title: string, source: string, kind: string, rate: number,
    extension: string, action: string = '') {
    this.picture = action !== '';
    this.video = !this.picture && kind === 'video';
    this.clipboard = action === 'copy';
    if (this.picture) {
      if (!(this.clipboard && extension === 'png' ||
        action === 'save' && ['png', 'jpg', 'webp', 'bmp'].includes(extension))) throw new Error('图片格式不匹配');
    } else if (!(kind === 'audio' && extension === 'weba' || this.video && ['mp4', 'mov', 'mkv', 'webm'].includes(extension)) ||
      ![0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 3].includes(rate)) throw new Error('不支持所选的保存格式或播放速度');
    this.token = token;
    this.source = source;
    const name = title.replace(/\.[^.]*$/, '').replace(/[\\/:*?"<>|]/g, '_').slice(0, 120);
    this.name = name + (this.picture ? ' - MediaBuds.' : ' ' + rate + 'x.') + extension;
    this.temporary = `${cache}/media-${token}.partial`;
    this.output = fs.openSync(this.temporary, fs.OpenMode.CREATE | fs.OpenMode.WRITE_ONLY);
  }

  append(value: string, position: number): void {
    if (this.closed || value.length > 350000) throw new Error('导出数据无效');
    const bytes = new util.Base64Helper().decodeSync(value);
    if (position !== -1) {
      if (!this.video || !Number.isSafeInteger(position) || position < 0 || position > this.size + 16 * 1024 * 1024)
        throw new Error('导出数据无效');
      fs.lseek(this.output.fd, position);
    }
    this.size = Math.max(this.size, (position === -1 ? this.size : position) + bytes.length);
    if (this.picture && this.size > 64 * 1024 * 1024) throw new Error('图片内容无效或超过 64 MB');
    let offset = 0;
    while (offset < bytes.length) {
      const written = fs.writeSync(this.output.fd, bytes.slice(offset).buffer);
      if (written <= 0) throw new Error(this.picture ? '无法保存图片' : '无法写入媒体文件');
      offset += written;
    }
  }

  private close(): void {
    if (this.closed) return;
    this.closed = true;
    fs.closeSync(this.output);
  }

  async save(context: common.Context): Promise<boolean> {
    if (this.closed) return false;
    this.close();
    if (this.clipboard) {
      const file = fs.openSync(this.temporary, fs.OpenMode.READ_ONLY);
      try {
        const source = image.createImageSource(file.fd);
        try {
          const pixels = await source.createPixelMap();
          try {
            const data = pasteboard.createData(pasteboard.MIMETYPE_PIXELMAP, pixels);
            await pasteboard.getSystemPasteboard().setData(data);
            return true;
          } finally { await pixels.release(); }
        } finally { await source.release(); }
      } finally { fs.closeSync(file); }
    }
    const uris = await new picker.DocumentViewPicker(context).save({ newFileNames: [this.name] });
    if (!uris.length) return false;
    if (uris[0] === this.source) throw new Error('请选择其他文件名，保留当前原文件');
    const output = fs.openSync(uris[0], fs.OpenMode.WRITE_ONLY);
    try { await fs.copyFile(this.temporary, output.fd); }
    finally { fs.closeSync(output); }
    return true;
  }

  discard(): void {
    try { this.close(); }
    finally { if (fs.accessSync(this.temporary)) fs.unlinkSync(this.temporary); }
  }
}
