const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '../../..');
const source = path.join(root, 'packages/ui/src');
const targets = [
  'apps/electron/src/renderer',
  'apps/android/app/src/main/assets/ui',
  'apps/harmony/entry/src/main/resources/rawfile/ui'
];
const files = fs.readdirSync(source).filter((file) => /\.(html|css|js|png)$/.test(file));
const { buildSync } = require('esbuild');
const { mediaExtensions } = require('../../core');
const license = ['@noble/ciphers', '@noble/hashes', 'fflate'].map(name =>
  fs.readFileSync(path.join(root, 'node_modules', name, 'LICENSE'), 'utf8').replace(/\r\n/g, '\n').trim()).join('\n');
const backup = Buffer.from(buildSync({
  entryPoints: [path.join(source, 'portable.mjs')], bundle: true, write: false,
  format: 'iife', globalName: 'portable', target: 'es2020', minify: true,
  banner: { js: '/*\n' + license + '\n*/' },
  define: {
    APP_VERSION: JSON.stringify(require('../../../package.json').version),
    EXTENSIONS: JSON.stringify(Object.values(mediaExtensions).flat())
  }
}).outputFiles[0].contents);
files.push('portable.js');
let stale = false;
for (const target of targets) {
  const directory = path.join(root, target);
  if (!process.argv.includes('--check')) fs.mkdirSync(directory, { recursive: true });
  for (const file of files) {
    const from = file === 'portable.js' ? backup : fs.readFileSync(path.join(source, file));
    const to = path.join(directory, file);
    if (process.argv.includes('--check')) {
      if (!fs.existsSync(to) || !from.equals(fs.readFileSync(to))) {
        console.error(`UI 副本未同步: ${path.relative(root, to)}`);
        stale = true;
      }
    } else fs.writeFileSync(to, from);
  }
}
if (stale) process.exitCode = 1;
