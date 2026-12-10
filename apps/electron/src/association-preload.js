const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('associationGuide', {
  load: () => ipcRenderer.invoke('mediabuds:guide-load'),
  openSettings: () => ipcRenderer.invoke('mediabuds:guide-settings'),
  finish: (extensions) => ipcRenderer.invoke('mediabuds:guide-finish', extensions)
});
