import { app, BrowserWindow, Menu, ipcMain } from 'electron';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import started from 'electron-squirrel-startup';

const require = createRequire(import.meta.url);

if (process.platform === 'linux') {
  app.commandLine.appendSwitch('disable-features', 'HardwareMediaKeyHandling');
}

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

let mainWindow = null;
let mprisPlayer = null;

function setupMprisService() {
  if (process.platform !== 'linux' || mprisPlayer) return;
  try {
    const MprisPlayer = require('mpris-service');
    const player = MprisPlayer({
      name: 'nocturnus',
      identity: 'Nocturnus',
      supportedUriSchemes: ['http', 'https', 'file'],
      supportedMimeTypes: ['audio/mpeg', 'audio/flac', 'audio/ogg', 'audio/mp4', 'audio/webm'],
      supportedInterfaces: ['player'],
    });

    player.canControl = true;
    player.canPlay = true;
    player.canPause = true;
    player.canSeek = true;
    player.canGoNext = false;
    player.canGoPrevious = false;
    player.playbackStatus = 'Stopped';

    const sendCmd = (type, extra = {}) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('mpris-command', { type, ...extra });
      }
    };

    player.on('raise', () => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.show();
        mainWindow.focus();
      }
    });
    player.on('quit', () => app.quit());
    player.on('play', () => sendCmd('play'));
    player.on('pause', () => sendCmd('pause'));
    player.on('playpause', () => sendCmd('playpause'));
    player.on('stop', () => sendCmd('stop'));
    player.on('next', () => sendCmd('next'));
    player.on('previous', () => sendCmd('previous'));
    player.on('seek', (offsetUs) => {
      if (typeof offsetUs === 'number') {
        sendCmd('seekBy', { offsetSeconds: offsetUs / 1_000_000 });
      }
    });
    player.on('position', (event) => {
      if (event && typeof event.position === 'number') {
        sendCmd('seekTo', { positionSeconds: event.position / 1_000_000 });
      }
    });

    mprisPlayer = player;
  } catch (err) {
    console.warn('[mpris] Failed to initialize MPRIS service:', err?.message || err);
  }
}

const createWindow = () => {
  mainWindow = new BrowserWindow({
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
  setupMprisService();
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

ipcMain.on('mpris-update', (_event, payload) => {
  if (!mprisPlayer || !payload) return;
  try {
    if (payload.playbackStatus) {
      mprisPlayer.playbackStatus = payload.playbackStatus;
    }
    if (typeof payload.canGoNext === 'boolean') {
      mprisPlayer.canGoNext = payload.canGoNext;
    }
    if (typeof payload.canGoPrevious === 'boolean') {
      mprisPlayer.canGoPrevious = payload.canGoPrevious;
    }
    if (payload.trackId) {
      const safeId = String(payload.trackId).replace(/[^A-Za-z0-9_]/g, '_') || '0';
      mprisPlayer.metadata = {
        'mpris:trackid': mprisPlayer.objectPath(`track/${safeId}`),
        'mpris:length': Math.max(0, Math.round((payload.duration || 0) * 1_000_000)),
        ...(payload.artworkUrl ? { 'mpris:artUrl': payload.artworkUrl } : {}),
        'xesam:title': payload.title || 'Nocturnus',
        'xesam:album': payload.album || '',
        'xesam:artist': [payload.artist || ''],
      };
    } else {
      mprisPlayer.metadata = {};
    }
  } catch (err) {
    console.warn('[mpris] Failed to update metadata:', err?.message || err);
  }
});
