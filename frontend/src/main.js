import { app, BrowserWindow, Menu, ipcMain } from 'electron';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import crypto from 'node:crypto';
import started from 'electron-squirrel-startup';

function getStableClientDeviceId() {
  for (const p of ['/etc/machine-id', '/var/lib/dbus/machine-id']) {
    try {
      const raw = fs.readFileSync(p, 'utf8').trim();
      if (raw) {
        return 'desktop-' + crypto.createHash('sha256').update(raw).digest('hex').slice(0, 16);
      }
    } catch {
      // Ignore missing or unreadable machine-id paths
    }
  }

  const filePath = path.join(app.getPath('userData'), 'nocturnus-device.json');
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    if (parsed && typeof parsed.clientDeviceId === 'string' && parsed.clientDeviceId.trim()) {
      return parsed.clientDeviceId.trim();
    }
  } catch {
    // Ignore missing or invalid persisted device file
  }

  const clientDeviceId = 'desktop-' + crypto.randomBytes(8).toString('hex');
  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, JSON.stringify({ clientDeviceId }), 'utf8');
  } catch {
    // Ignore persistence errors
  }
  return clientDeviceId;
}

function getStableDeviceInfo() {
  const defaultName = os.hostname() || 'Nocturnus Desktop';
  const clientDeviceId = getStableClientDeviceId();
  return { clientDeviceId, defaultName, deviceType: 'desktop' };
}

if (started) {
  app.quit();
}

const createWindow = () => {
  const mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    frame: false,
    titleBarStyle: 'hidden',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
    },
  });

  Menu.setApplicationMenu(null);

  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (
      input.key === 'F12' ||
      (input.control && input.shift && input.key.toLowerCase() === 'i')
    ) {
      mainWindow.webContents.toggleDevTools();
      event.preventDefault();
    }
  });

  if (MAIN_WINDOW_VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(MAIN_WINDOW_VITE_DEV_SERVER_URL);
  } else {
    mainWindow.loadFile(path.join(__dirname, `../renderer/${MAIN_WINDOW_VITE_NAME}/index.html`));
  }
};

app.whenReady().then(() => {
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

ipcMain.on('window-minimize', (event) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (win) win.minimize();
});

ipcMain.on('window-toggle-maximize', (event) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win) return;
  if (win.isMaximized()) win.unmaximize();
  else win.maximize();
});

ipcMain.on('window-close', (event) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (win) win.close();
});

ipcMain.handle('get-device-info', () => getStableDeviceInfo());
