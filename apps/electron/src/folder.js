const fs = require('node:fs');
const path = require('node:path');

function collectMedia(directory) {
  const entries = [];
  const folders = [];
  const pending = [directory];
  while (pending.length) {
    const current = pending.pop();
    let children;
    try { children = fs.readdirSync(current, { withFileTypes: true }); }
    catch (_) { continue; }
    for (const child of children) {
      if (child.isSymbolicLink()) continue;
      const source = path.join(current, child.name);
      if (child.isDirectory()) {
        folders.push(path.relative(directory, source).split(path.sep).join('/'));
        pending.push(source);
      } else if (child.isFile()) {
        entries.push({ source, folderPath: path.relative(directory, current).split(path.sep).join('/') });
      }
    }
  }
  entries.sort((a, b) => a.source.localeCompare(b.source, 'zh-CN', { numeric: true }));
  folders.sort((a, b) => a.localeCompare(b, 'zh-CN', { numeric: true }));
  return { entries, folders };
}

module.exports = { collectMedia };
