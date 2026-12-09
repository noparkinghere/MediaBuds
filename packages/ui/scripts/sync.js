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
let stale = false;
for (const target of targets) {
  const directory = path.join(root, target);
  if (!process.argv.includes('--check')) fs.mkdirSync(directory, { recursive: true });
  for (const file of files) {
    const from = fs.readFileSync(path.join(source, file));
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
