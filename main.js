const { app, BrowserWindow, globalShortcut, ipcMain, Menu, session } = require('electron');
const path = require('path'), fs = require('fs');
const cfg = JSON.parse(fs.readFileSync(path.join(__dirname, 'config.json'), 'utf8'));
const sf = () => path.join(app.getPath('userData'), 'settings.json');
let st = { hotkey: 'F8' }, win;
try { st = { ...st, ...JSON.parse(fs.readFileSync(sf(), 'utf8')) }; } catch {}

function reg() {
  globalShortcut.unregisterAll();
  try { return globalShortcut.register(st.hotkey, () => win && win.webContents.send('toggle-mute')); } catch { return false; }
}

if (!app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });

app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  session.defaultSession.setPermissionRequestHandler((wc, perm, cb) => cb(perm === 'media'));
  win = new BrowserWindow({
    width: 1000, height: 680, minWidth: 720, minHeight: 480, backgroundColor: '#12151f', title: 'Discore',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true }
  });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  reg();
});

ipcMain.handle('get-config', () => ({ server: cfg.server, hotkey: st.hotkey }));
ipcMain.handle('set-hotkey', (e, k) => {
  const old = st.hotkey; st.hotkey = k;
  if (!reg()) { st.hotkey = old; reg(); return { ok: false, hotkey: old }; }
  try { fs.writeFileSync(sf(), JSON.stringify(st)); } catch {}
  return { ok: true, hotkey: k };
});
app.on('will-quit', () => globalShortcut.unregisterAll());
app.on('window-all-closed', () => app.quit());
