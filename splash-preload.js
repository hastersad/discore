const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('upd', {
  on: f => ipcRenderer.on('upd', (e, d) => f(d)),
  install: () => ipcRenderer.send('upd-install'),
  skip: () => ipcRenderer.send('upd-skip')
});
