const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mediabuds-open-smoke-'));
const { wav } = require('./audio-fixture');

try {
  const first = path.join(root, 'first.wav');
  const second = path.join(root, 'second.png');
  wav(first);
  fs.writeFileSync(path.join(root, 'first.lrc'), '[00:00.00]First line\n[00:02.90]Last line');
  fs.copyFileSync(path.resolve(__dirname, '../assets/app_icon.png'), second);
  const executable = process.argv.slice(2).find(arg => !arg.startsWith('--')) || path.resolve(__dirname, '../node_modules/electron/dist/electron.exe');
  const packaged = path.basename(executable).toLowerCase() === 'mediabuds.exe';
  const run = (profile, ...paths) => {
    const args = [...(packaged ? [] : [path.resolve(__dirname, '../apps/electron')]), '--smoke-open', ...paths];
    const result = spawnSync(executable, args, {
      cwd: path.resolve(__dirname, '..'), encoding: 'utf8', timeout: 60000,
      env: { ...process.env, MEDIABUDS_SMOKE_OPEN_DATA: path.join(root, profile), MEDIABUDS_SMOKE_OPEN_SECOND: second }
    });
    if (result.stdout) process.stdout.write(result.stdout);
    if (result.stderr) process.stderr.write(result.stderr);
    if (result.error) throw result.error;
    if (result.status !== 0) throw new Error(`文件打开冒烟检查失败，退出码 ${result.status}`);
  };
  if (!process.argv.includes('--photos-only')) run('data', first);
  const batch = path.join(root, '批量打开 2.png');
  fs.copyFileSync(second, batch);
  run('photo-windows', second, batch);
} finally {
  fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}
