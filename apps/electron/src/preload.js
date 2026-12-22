const { contextBridge, ipcRenderer } = require('electron');
function call(method, ...args) { return ipcRenderer.invoke('mediabuds:' + method, ...args).then((result) => {
  if (result && result.__error) throw new Error(result.__error);
  return result;
}); }
contextBridge.exposeInMainWorld('mediaBuds', {
  ...(process.platform === 'win32' && {
    showInFolder: id => call('showInFolder', id),
    compactWindow: (mode, size) => call('compactWindow', mode, size),
    windowAction: (action) => call('windowAction', action),
    videoWindowDrag: (phase, x, y) => ipcRenderer.send('mediabuds:videoWindowDrag', phase, x, y)
  }),
  associationInfo: () => call('associationInfo'),
  loadDefaults: () => call('loadDefaults'),
  applyDefaults: extensions => call('applyDefaults', extensions),
  finishDefaults: () => call('finishDefaults'),
  resolveBilibiliShortLink: (code) => call('resolveBilibiliShortLink', code),
  bilibiliDetails: (id) => call('bilibiliDetails', id),
  bilibiliPlayer: (url, login) => call('bilibiliPlayer', url, login),
  bilibiliPlayerBounds: (bounds) => call('bilibiliPlayerBounds', bounds),
  bilibiliAccount: () => call('bilibiliAccount'),
  bilibiliSignOut: () => call('bilibiliSignOut'),
  bilibiliDownload: (id, part) => call('bilibiliDownload', id, part),
  beginSpeedExport: (id, rate, extension) => call('beginSpeedExport', id, rate, extension),
  appendSpeedExport: (token, chunk, position) => call('appendSpeedExport', token, chunk, position),
  finishSpeedExport: (token, keep) => call('finishSpeedExport', token, keep),
  list: () => call('list'),
  openPhotos: (ids, listId) => call('openPhotos', ids, listId),
  openVideos: (ids, listId) => call('openVideos', ids, listId),
  initialMedia: () => call('initialMedia'),
  editingPhoto: id => call('editingPhoto', id),
  onLibraryChange: callback => {
    const listener = () => callback();
    ipcRenderer.on('mediabuds:library-changed', listener);
    return () => ipcRenderer.removeListener('mediabuds:library-changed', listener);
  },
  takePendingOpen: () => call('takePendingOpen'),
  onExternalOpen: (callback) => {
    const listener = () => callback();
    ipcRenderer.on('mediabuds:external-open', listener);
    return () => ipcRenderer.removeListener('mediabuds:external-open', listener);
  },
  importFiles: () => call('importFiles', document.documentElement.lang),
  importFolder: () => call('importFolder'),
  getPlaylists: () => call('getPlaylists'),
  savePlaylists: (lists) => call('savePlaylists', lists),
  remove: (id) => call('remove', id),
  mediaUrl: (id) => call('mediaUrl', id),
  copyText: text => call('copyText', text),
  mediaFile: (id, action) => call('mediaFile', id, action, document.documentElement.lang),
  putPicture: (id, action, extension, data) => call('putPicture', id, action, extension, data, document.documentElement.lang),
  lyrics: id => call('lyrics', id),
  exportConfig: value => call('exportConfig', value),
  importConfig: () => call('importConfig'),
  exportPlaylistFile: (value) => call('exportPlaylistFile', value, document.documentElement.lang),
  importPlaylistFile: () => call('importPlaylistFile', document.documentElement.lang)
});
