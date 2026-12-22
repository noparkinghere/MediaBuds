const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const archive = path.join(fs.realpathSync.native(path.resolve(__dirname, '..')), '.local-archive');
fs.mkdirSync(archive, { recursive: true });
if (fs.realpathSync.native(archive) !== archive) throw new Error('Test directory must stay inside the project');
const root = fs.mkdtempSync(path.join(archive, 'mediabuds-open-smoke-'));
const { wav } = require('./audio-fixture');

try {
  const first = path.join(root, 'first.wav');
  const second = path.join(root, 'second.png');
  wav(first);
  fs.writeFileSync(path.join(root, 'first.lrc'), '[00:00.00]First line\n[00:02.90]Last line');
  fs.copyFileSync(path.resolve(__dirname, '../assets/app_icon.png'), second);
  const options = process.argv.slice(2);
  const pair = options.indexOf('--fit-pair');
  const samples = pair < 0 ? null : options.splice(pair, 3).slice(1).map(file => fs.realpathSync.native(file));
  if (samples && samples.length !== 2) throw new Error('Expected --fit-pair <portrait> <landscape>');
  const executable = options.find(arg => !arg.startsWith('--')) || path.resolve(__dirname, '../node_modules/electron/dist/electron.exe');
  const packaged = path.basename(executable).toLowerCase() === 'mediabuds.exe';
  const scale = options.filter(arg => /^--force-device-scale-factor=\d+(\.\d+)?$/.test(arg));
  const run = (profile, ...paths) => {
    const args = [...scale, ...(packaged ? [] : [path.resolve(__dirname, '../apps/electron')]), '--smoke-open',
      ...(profile === 'video-fit' ? ['--smoke-video-fit'] : []), ...paths];
    const result = spawnSync(executable, args, {
      cwd: path.resolve(__dirname, '..'), encoding: 'utf8', timeout: 60000,
      env: { ...process.env, TMPDIR: root, TMP: root, TEMP: root, MEDIABUDS_SMOKE_OPEN_DATA: path.join(root, profile), MEDIABUDS_SMOKE_OPEN_SECOND: second }
    });
    if (result.stdout) process.stdout.write(result.stdout);
    if (result.stderr) process.stderr.write(result.stderr);
    if (result.error) throw result.error;
    if (result.status !== 0) throw new Error(`文件打开冒烟检查失败，退出码 ${result.status}`);
  };
  if (samples || options.includes('--fit-only')) {
    run('video-fit', ...(samples ?? []));
    return;
  }
  const videosOnly = process.argv.includes('--videos-only');
  const photosOnly = process.argv.includes('--photos-only');
  if (!videosOnly && !photosOnly) run('data', first);
  if (!videosOnly) {
    const batch = path.join(root, '批量打开 2.png');
    fs.copyFileSync(second, batch);
    run('photo-windows', second, batch);
  }
  if (!photosOnly) {
    const clips = ['step-test.mp4', '批量视频 2.mp4'].map(name => path.join(root, name));
    for (const file of clips) fs.copyFileSync(path.resolve(__dirname, '../apps/electron/test/fixtures/steps.mp4'), file);
    run('video-windows', ...clips);
    run('video-fit');
  }
} finally {
  fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}
