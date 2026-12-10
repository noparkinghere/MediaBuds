import { common } from '@kit.AbilityKit';
import fs from '@ohos.file.fs';
import picker from '@ohos.file.picker';
import util from '@ohos.util';

export class SpeedOutput {
  readonly token: string;
  private readonly temporary: string;
  private readonly source: string;
  private readonly name: string;
  private readonly output: fs.File;
  private closed: boolean = false;

  constructor(cache: string, token: string, title: string, source: string, kind: string, rate: number, extension: string) {
    if (!(kind === 'audio' && extension === 'weba' || kind === 'video' && extension === 'webm') ||
      ![0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 3].includes(rate)) throw new Error('无法保存此媒体的倍速文件');
    this.token = token;
    this.source = source;
    const name = title.replace(/\.[^.]*$/, '').replace(/[\\/:*?"<>|]/g, '_').slice(0, 120);
    this.name = `${name} ${rate}x.${extension}`;
    this.temporary = `${cache}/speed-${token}.partial`;
    this.output = fs.openSync(this.temporary, fs.OpenMode.CREATE | fs.OpenMode.WRITE_ONLY);
  }

  append(value: string): void {
    if (this.closed || value.length > 350000) throw new Error('导出数据无效');
    const bytes = new util.Base64Helper().decodeSync(value);
    let offset = 0;
    while (offset < bytes.length) {
      const written = fs.writeSync(this.output.fd, bytes.slice(offset).buffer);
      if (written <= 0) throw new Error('无法写入倍速文件');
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
