const fs = require('node:fs');
const path = require('node:path');

function wav(file, seconds = 3) {
  const samples = 8000 * seconds;
  const output = Buffer.alloc(44 + samples * 2);
  output.write('RIFF', 0);
  output.writeUInt32LE(output.length - 8, 4);
  output.write('WAVEfmt ', 8);
  output.writeUInt32LE(16, 16);
  output.writeUInt16LE(1, 20);
  output.writeUInt16LE(1, 22);
  output.writeUInt32LE(8000, 24);
  output.writeUInt32LE(16000, 28);
  output.writeUInt16LE(2, 32);
  output.writeUInt16LE(16, 34);
  output.write('data', 36);
  output.writeUInt32LE(samples * 2, 40);
  for (let index = 0; index < samples; index++)
    output.writeInt16LE(Math.round(6000 * Math.sin(index * 2 * Math.PI * 440 / 8000)), 44 + index * 2);
  // ID3v2.3 in a RIFF chunk exercises the same browser tag reader as MP3 and FLAC.
  const frame = (key, content) => {
    const header = Buffer.alloc(10);
    header.write(key);
    header.writeUInt32BE(content.length, 4);
    return Buffer.concat([header, content]);
  };
  const cover = fs.readFileSync(path.resolve(__dirname, '../apps/electron/assets/app.png'));
  const tags = Buffer.concat([
    frame('TIT2', Buffer.from('\0Morning Light')),
    frame('TPE1', Buffer.from('\0MediaBuds')),
    frame('TALB', Buffer.from('\0Test Sessions')),
    frame('APIC', Buffer.concat([Buffer.from('\0image/png\0\x03\0'), cover])),
    frame('USLT', Buffer.from('\0eng\0[00:00.00]Embedded first line\n[00:02.00]Embedded next line'))
  ]);
  const header = Buffer.alloc(18);
  header.write('id3 ', 0);
  header.writeUInt32LE(tags.length + 10, 4);
  header.write('ID3', 8);
  header[11] = 3;
  for (let i = 0; i < 4; i++) header[17 - i] = (tags.length >> (7 * i)) & 0x7f;
  const fileBytes = Buffer.concat([output, header, tags, Buffer.alloc(tags.length % 2)]);
  fileBytes.writeUInt32LE(fileBytes.length - 8, 4);
  fs.writeFileSync(file, fileBytes);
}
module.exports = { wav };
