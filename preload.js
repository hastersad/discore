const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('desk', {
  config: () => ipcRenderer.invoke('get-config'),
  setHotkey: k => ipcRenderer.invoke('set-hotkey', k),
  onMute: f => ipcRenderer.on('toggle-mute', () => f())
});
