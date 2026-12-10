(function () {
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
        reject(new Error('未连接到本地播放器'));
        return;
      }
      const message = JSON.stringify({ id, method, args });
      if (typeof native.postMessage === 'function') native.postMessage(message);
      else native.invoke(message);
    });
  }
  window.mediaBuds = {
    list: () => invoke('list'),
    onlinePlaybackAvailable: () => invoke('onlinePlaybackAvailable'),
    resolveBilibiliShortLink: (code) => invoke('resolveBilibiliShortLink', code),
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
    exportPlaylistFile: (value) => invoke('exportPlaylistFile', value),
    importPlaylistFile: () => invoke('importPlaylistFile')
  };
})();
