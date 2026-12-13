const fs = require('node:fs');
const path = require('node:path');
const { build, version } = require('../package.json');

const staging = path.resolve(__dirname, '..', build.directories.output);
const release = path.resolve(__dirname, '../../../release/Windows');
const installer = `MediaBuds-Setup-${version}-x64.exe`;
fs.mkdirSync(release, { recursive: true });
fs.copyFileSync(path.join(staging, installer), path.join(release, installer));
console.log(path.join(release, installer));
