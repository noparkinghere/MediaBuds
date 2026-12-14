const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mediabuds-open-smoke-'));
function wav(file) {
  const samples = 24000;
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
  fs.writeFileSync(file, output);
}

try {
  const first = path.join(root, 'first.wav');
  const second = path.join(root, 'second.png');
  wav(first);
  fs.writeFileSync(path.join(root, 'first.lrc'), '[00:00.00]First line\n[00:02.90]Last line');
  fs.copyFileSync(path.resolve(__dirname, '../assets/app_icon.png'), second);
  const executable = process.argv[2] || path.resolve(__dirname, '../node_modules/electron/dist/electron.exe');
  const packaged = path.basename(executable).toLowerCase() === 'mediabuds.exe';
  const args = packaged ? ['--smoke-open', first] : [path.resolve(__dirname, '../apps/electron'), '--smoke-open', first];
  const result = spawnSync(executable, args, {
    cwd: path.resolve(__dirname, '..'), encoding: 'utf8', timeout: 60000,
    env: { ...process.env, MEDIABUDS_SMOKE_OPEN_DATA: path.join(root, 'data'), MEDIABUDS_SMOKE_OPEN_SECOND: second }
  });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`文件打开冒烟检查失败，退出码 ${result.status}`);
} finally {
  fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}
