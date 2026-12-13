const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('associationGuide', {
  load: () => ipcRenderer.invoke('mediabuds:guide-load'),
  defaults: () => ipcRenderer.invoke('mediabuds:guide-defaults'),
  openSettings: (extensions) => ipcRenderer.invoke('mediabuds:guide-settings', extensions),
  finish: (extensions) => ipcRenderer.invoke('mediabuds:guide-finish', extensions)
});
