const { app, BrowserWindow, globalShortcut, ipcMain, Menu, session, Notification, nativeImage } = require('electron');
const path = require('path'), fs = require('fs');
const cfg = JSON.parse(fs.readFileSync(path.join(__dirname, 'config.json'), 'utf8'));
const sf = () => path.join(app.getPath('userData'), 'settings.json');
let st = { hotkey: 'F8' }, win = null, splash = null, started = false, busy = false, autoUpdater = null;
try { st = { ...st, ...JSON.parse(fs.readFileSync(sf(), 'utf8')) }; } catch {}
const save = () => { try { fs.writeFileSync(sf(), JSON.stringify(st)); } catch {} };
try { autoUpdater = require('electron-updater').autoUpdater; } catch (e) { console.error('electron-updater:', e.message); }

function reg() {
  globalShortcut.unregisterAll();
  try { return globalShortcut.register(st.hotkey, () => win && win.webContents.send('toggle-mute')); } catch { return false; }
}

function createWindow() {
  win = new BrowserWindow({
    width: 1000, height: 680, minWidth: 720, minHeight: 480, backgroundColor: '#12151f', title: 'Discore',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true }
  });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  reg();
}

// Открываем основное окно (один раз) и закрываем окно обновления
function openMain() {
  if (started) return; started = true;
  createWindow();
  if (splash && !splash.isDestroyed()) splash.close();
  splash = null;
}

// ---------- обновления ----------
const say = o => { if (splash && !splash.isDestroyed()) splash.webContents.send('upd', o); };
function startUpdates() {
  if (!app.isPackaged || !autoUpdater) return openMain();     // при разработке обновлений нет
  splash = new BrowserWindow({
    width: 400, height: 300, frame: false, transparent: true, resizable: false, alwaysOnTop: true, show: false,
    webPreferences: { preload: path.join(__dirname, 'splash-preload.js'), contextIsolation: true }
  });
  splash.once('ready-to-show', () => splash.show());
  splash.loadFile(path.join(__dirname, 'renderer', 'splash.html'));
  autoUpdater.autoDownload = true;
  autoUpdater.on('checking-for-update', () => say({ s: 'check' }));
  autoUpdater.on('update-available', () => { busy = true; say({ s: 'progress', p: 0 }); });
  autoUpdater.on('download-progress', p => say({ s: 'progress', p: p.percent, t: p.transferred, n: p.total }));
  autoUpdater.on('update-downloaded', () => say({ s: 'ready' }));
  autoUpdater.on('update-not-available', openMain);
  autoUpdater.on('error', e => { console.error('Ошибка обновления:', e); busy = true; say({ s: 'error', m: String((e && e.message) || e).slice(0, 140) }); });
  splash.webContents.once('did-finish-load', () => {
    autoUpdater.checkForUpdates().catch(e => { console.error(e); openMain(); });
    setTimeout(() => { if (!busy) openMain(); }, 20000);      // нет ответа 20 секунд: не задерживаем запуск
  });
}
ipcMain.on('upd-install', () => autoUpdater && autoUpdater.quitAndInstall(true, true));
ipcMain.on('upd-skip', openMain);

if (!app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });

app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  session.defaultSession.setPermissionRequestHandler((wc, perm, cb) => cb(perm === 'media'));
  startUpdates();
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
