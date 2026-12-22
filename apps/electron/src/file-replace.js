const fs = require('node:fs');
const { setTimeout: delay } = require('node:timers/promises');

// Windows may briefly lock either side of a rename. Retry the rename only,
// without removing the prior file or re-running an encoder or a library edit.
const waits = [10, 20, 40, 80, 160, 250, 350, 500];
function retryDelay(error, attempt) {
  if (attempt >= waits.length || !['EPERM', 'EBUSY', 'EACCES'].includes(error.code)) throw error;
  return waits[attempt];
}

async function retryRename(rename) {
  for (let attempt = 0; ; attempt++) {
    try { return await rename(); }
    catch (error) { await delay(retryDelay(error, attempt)); }
  }
}

function replaceFile(source, target) {
  return retryRename(() => fs.promises.rename(source, target));
}

// Existing synchronous imports must commit before the next Explorer request.
// Bound the time spent waiting on that path. Interactive saves use retryRename.
function replaceFileSync(source, target) {
  for (let attempt = 0; ; attempt++) {
    try { return fs.renameSync(source, target); }
    catch (error) {
      if (attempt >= 5) throw error;
      const ms = retryDelay(error, attempt);
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
    }
  }
}

module.exports = { replaceFile, replaceFileSync, retryRename };
