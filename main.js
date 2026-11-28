const { app, BrowserWindow, globalShortcut, ipcMain, Menu, session, Notification, nativeImage } = require('electron');
const path = require('path'), fs = require('fs');
const cfg = JSON.parse(fs.readFileSync(path.join(__dirname, 'config.json'), 'utf8'));
const sf = () => path.join(app.getPath('userData'), 'settings.json');
let st = { hotkey: 'F8' }, win;
try { st = { ...st, ...JSON.parse(fs.readFileSync(sf(), 'utf8')) }; } catch {}
const save = () => { try { fs.writeFileSync(sf(), JSON.stringify(st)); } catch {} };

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

ipcMain.handle('get-config', () => ({ server: cfg.server, hotkey: st.hotkey, autostart: app.getLoginItemSettings().openAtLogin }));
ipcMain.handle('set-hotkey', (e, k) => {
  const old = st.hotkey; st.hotkey = k;
  if (!reg()) { st.hotkey = old; reg(); return { ok: false, hotkey: old }; }
  save(); return { ok: true, hotkey: k };
});
ipcMain.handle('set-autostart', (e, on) => { app.setLoginItemSettings({ openAtLogin: !!on }); return app.getLoginItemSettings().openAtLogin; });
ipcMain.on('notify', (e, title, body) => {
  if (!win || win.isFocused() || !Notification.isSupported()) return;
  const n = new Notification({ title: String(title).slice(0, 60), body: String(body).slice(0, 200) });
  n.on('click', () => { win.show(); win.focus(); });
  n.show();
});
ipcMain.on('badge', (e, count, dataUrl) => {
  if (!win) return;
  try { win.setOverlayIcon(count > 0 ? nativeImage.createFromDataURL(dataUrl) : null, count > 0 ? count + ' непрочитанных' : ''); } catch {}
});
app.on('will-quit', () => globalShortcut.unregisterAll());
app.on('window-all-closed', () => app.quit());
