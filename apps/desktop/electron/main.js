const { app, BrowserWindow, ipcMain, shell, Menu, dialog } = require('electron');
const path = require('path');
const fs = require('fs');

const isDev = !!process.env.VITE_DEV_SERVER_URL;
const MAX_EXPORT_BYTES = 10 * 1024 * 1024;
let mainWindow = null;

function dataDir() {
  const dir = path.join(app.getPath('userData'), 'backups');
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function allowedExternalUrl(raw) {
  try {
    const url = new URL(raw);
    if (url.protocol === 'https:' && url.hostname === 'wa.me') return true;
    if (url.protocol === 'upi:' && url.pathname.startsWith('pay')) return true;
    return false;
  } catch {
    return false;
  }
}

function assertMainWindow(event) {
  if (!mainWindow || event.sender !== mainWindow.webContents) {
    throw new Error('Unauthorized IPC caller');
  }
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1480,
    height: 940,
    minWidth: 1180,
    minHeight: 720,
    show: false,
    backgroundColor: '#f8fafc',
    title: 'PetZone ERP',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
    },
  });

  Menu.setApplicationMenu(null);
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (isDev && url.startsWith(process.env.VITE_DEV_SERVER_URL)) return;
    if (url.startsWith('file://')) return;
    event.preventDefault();
  });
  if (isDev) {
    mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else {
    mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }
  mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (allowedExternalUrl(url)) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });
  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(() => {
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

ipcMain.handle('app:version', (event) => {
  assertMainWindow(event);
  return app.getVersion();
});

ipcMain.handle('app:print', async (event) => {
  assertMainWindow(event);
  if (!mainWindow) return false;
  return new Promise((resolve) => {
    mainWindow.webContents.print({ silent: false, printBackground: true }, (ok) => resolve(ok));
  });
});

ipcMain.handle('app:save-backup', async (event, payload) => {
  assertMainWindow(event);
  const text = typeof payload === 'string' ? payload : JSON.stringify(payload, null, 2);
  if (!text || Buffer.byteLength(text, 'utf8') > MAX_EXPORT_BYTES) {
    throw new Error('Backup payload is missing or exceeds the 10 MB limit');
  }
  JSON.parse(text);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const target = path.join(dataDir(), `petzone-backup-${stamp}.json`);
  fs.writeFileSync(target, text, 'utf8');
  return target;
});

ipcMain.handle('app:save-csv', async (event, input) => {
  assertMainWindow(event);
  const filename = String(input?.filename || 'petzone-export.csv');
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/.test(filename)) {
    throw new Error('Invalid export filename');
  }
  const content = String(input?.content ?? '');
  if (Buffer.byteLength(content, 'utf8') > MAX_EXPORT_BYTES) {
    throw new Error('Export exceeds the 10 MB limit');
  }
  const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
    defaultPath: path.join(app.getPath('documents'), filename.endsWith('.csv') ? filename : `${filename}.csv`),
    filters: [{ name: 'CSV', extensions: ['csv'] }],
  });
  if (canceled || !filePath) return null;
  fs.writeFileSync(filePath, content, 'utf8');
  return filePath;
});
