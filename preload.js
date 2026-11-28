const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('desk', {
  config: () => ipcRenderer.invoke('get-config'),
  setHotkey: k => ipcRenderer.invoke('set-hotkey', k),
  setAutostart: on => ipcRenderer.invoke('set-autostart', on),
  notify: (t, b) => ipcRenderer.send('notify', t, b),
  badge: (n, url) => ipcRenderer.send('badge', n, url),
  onMute: f => ipcRenderer.on('toggle-mute', () => f())
});
