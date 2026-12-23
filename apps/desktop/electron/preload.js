const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('petzone', {
  version: () => ipcRenderer.invoke('app:version'),
  print: () => ipcRenderer.invoke('app:print'),
  saveBackup: (payload) => ipcRenderer.invoke('app:save-backup', payload),
  saveCsv: (filename, content) => ipcRenderer.invoke('app:save-csv', { filename, content }),
  isDesktop: true,
  platform: process.platform,
});
