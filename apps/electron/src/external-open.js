const fs = require('node:fs');
const path = require('node:path');
const { mediaKind } = require('@mediabuds/core');

function mediaPathsFromArgs(args) {
  const paths = [];
  for (const arg of args) {
    if (typeof arg !== 'string' || !path.isAbsolute(arg) || !mediaKind(arg)) continue;
    try {
      if (fs.statSync(arg).isFile() && !paths.includes(arg)) paths.push(arg);
    } catch (_) { /* The file may have been moved or deleted. */ }
  }
  return paths;
}

module.exports = { mediaPathsFromArgs };
