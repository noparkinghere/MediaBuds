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
function mediaBundle(entry, globalName, attribution = '') {
  const build = buildSync({
    entryPoints: [path.join(source, entry)], bundle: true, write: false, metafile: true,
    absWorkingDir: root, format: 'iife', globalName, target: 'es2020', minify: true
  });
  const modules = new Set(Object.keys(build.metafile.inputs).map(input =>
    input.match(/^node_modules\/(?:@[^/]+\/)?[^/]+/)?.[0]).filter(Boolean));
  const notices = [...modules].sort().map(folder => {
    const directory = path.join(root, folder);
    const name = fs.readdirSync(directory).find(file => /^licen[cs]e(\.\w+)?$/i.test(file));
    return folder.slice('node_modules/'.length) + '\n' +
      fs.readFileSync(path.join(directory, name), 'utf8').replace(/\r\n/g, '\n').replaceAll('*/', '* /').trim();
  });
  return Buffer.from('/*\n' + attribution + notices.join('\n\n') + '\n*/\n' + build.outputFiles[0].text);
}
const bundles = new Map([
  ['portable.js', backup],
  ['mediabunny.worker.js', fs.readFileSync(path.join(root, 'node_modules/mediabunny/dist/bundles/mediabunny.worker.js'))],
  ['media-tags.js', mediaBundle('media-tags.mjs', 'mediaTags')],
  ['video-index.js', mediaBundle('video-index.mjs', 'videoIndex',
    'Mediabunny source https://registry.npmjs.org/mediabunny/-/mediabunny-' +
    require('../../../package.json').devDependencies.mediabunny + '.tgz\n' +
    'SoundTouchJS source https://github.com/cutterbl/SoundTouchJS/tree/v' +
    require('../../../package.json').devDependencies['@soundtouchjs/core'] + '\n')]
]);
files.push(...bundles.keys());
let stale = false;
for (const target of targets) {
  const directory = path.join(root, target);
  if (!process.argv.includes('--check')) fs.mkdirSync(directory, { recursive: true });
  for (const file of files) {
    const from = bundles.get(file) ?? fs.readFileSync(path.join(source, file));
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
