(function () {
  const t = window.i18n.text;
  if (window.mediaBuds) return;
  let sequence = 0;
  const pending = new Map();
  window.__mediaBudsResolve = (id, value, error) => {
    const request = pending.get(id);
    if (!request) return;
    pending.delete(id);
    error ? request.reject(new Error(error)) : request.resolve(value);
  };
  function invoke(method, ...args) {
    return new Promise((resolve, reject) => {
      const id = ++sequence;
      pending.set(id, { resolve, reject });
      const native = window.MediaBudsNative;
      if (!native || (typeof native.invoke !== 'function' && typeof native.postMessage !== 'function')) {
        pending.delete(id);
        reject(new Error(t('未连接到本地播放器')));
        return;
      }
      const message = JSON.stringify({ id, method, args });
      if (typeof native.postMessage === 'function') native.postMessage(message);
      else native.invoke(message);
    });
  }
  async function appendOutput(token, buffer, position) {
    const bytes = new Uint8Array(buffer);
    for (let start = 0; start < bytes.length; start += 256 * 1024) {
      const end = Math.min(start + 256 * 1024, bytes.length);
      let binary = '';
      for (let offset = start; offset < end; offset += 8192)
        binary += String.fromCharCode(...bytes.subarray(offset, Math.min(offset + 8192, end)));
      await invoke('appendOutput', token, btoa(binary), position == null ? -1 : position + start);
    }
  }
  window.mediaBuds = {
    list: () => invoke('list'),
    // HarmonyOS needs a synchronous decision when handling the system Back gesture.
    ...(location.protocol === 'resource:' && { editingPhoto: id => invoke('editingPhoto', id) }),
    onlinePlaybackAvailable: () => invoke('onlinePlaybackAvailable'),
    resolveBilibiliShortLink: (code) => invoke('resolveBilibiliShortLink', code),
    bilibiliDetails: (id) => invoke('bilibiliDetails', id),
    beginSpeedExport: (...args) => invoke('beginSpeedExport', ...args),
    appendSpeedExport: appendOutput,
    copyText: text => invoke('copyText', text),
    importLyrics: () => invoke('importLyrics'),
    async putPicture(id, action, extension, data) {
      const token = await invoke('beginPicture', id, action, extension);
      try {
        await appendOutput(token, data);
        return await invoke('finishOutput', token, true);
      } catch (error) {
        await invoke('finishOutput', token, false).catch(() => {});
        throw error;
      }
    },
    finishSpeedExport: (token, keep) => invoke('finishOutput', token, keep),
    takePendingOpen: () => invoke('takePendingOpen'),
    onExternalOpen: (callback) => {
      const listener = () => callback();
      window.addEventListener('mediabuds-external-open', listener);
      return () => window.removeEventListener('mediabuds-external-open', listener);
    },
    importFiles: () => invoke('importFiles'),
    importFolder: () => invoke('importFolder'),
    getPlaylists: () => invoke('getPlaylists'),
    savePlaylists: (lists) => invoke('savePlaylists', lists),
    remove: (id) => invoke('remove', id),
    mediaUrl: (id) => invoke('mediaUrl', id),
    exportConfig: value => invoke('exportConfig', value),
    importConfig: () => invoke('importConfig'),
    exportPlaylistFile: (value) => invoke('exportPlaylistFile', value),
    importPlaylistFile: () => invoke('importPlaylistFile')
  };
})();
