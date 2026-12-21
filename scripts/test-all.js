const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { once } = require('node:events');

const root = fs.realpathSync.native(path.resolve(__dirname, '..'));
const archive = path.join(root, '.local-archive');
fs.mkdirSync(archive, { recursive: true });
if (fs.realpathSync.native(archive) !== archive) throw new Error('Test directory must stay inside the project');

async function run() {
  const npm = process.env.npm_execpath;
  if (!npm) throw new Error('Run this suite with npm run test:all');
  // Wait for the current suite to exit before removing its files on cancellation.
  process.once('SIGINT', () => { process.exitCode = 130; });
  process.once('SIGTERM', () => { process.exitCode = 143; });
  const temp = fs.mkdtempSync(path.join(archive, 'test-'));
  try {
    const env = { ...process.env, TMPDIR: temp, TMP: temp, TEMP: temp };
    for (const suite of ['test', 'smoke', 'smoke:file-open']) {
      const child = spawn(process.execPath, [npm, 'run', suite], {
        cwd: root, env, stdio: 'inherit', windowsHide: true
      });
      const [code] = await once(child, 'close');
      if (process.exitCode) return;
      if (code !== 0) {
        process.exitCode = code || 1;
        return;
      }
    }
  } finally {
    if (fs.realpathSync.native(temp) !== temp || path.dirname(temp) !== archive)
      throw new Error(`Test directory changed during execution: ${temp}`);
    fs.rmSync(temp, { recursive: true, maxRetries: 15, retryDelay: 100 });
    if (fs.existsSync(temp)) throw new Error(`Test directory still exists: ${temp}`);
  }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
