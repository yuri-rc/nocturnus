const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  minimize: () => ipcRenderer.send('window-minimize'),
  toggleMaximize: () => ipcRenderer.send('window-toggle-maximize'),
  close: () => ipcRenderer.send('window-close'),
  isMaximized: () => ipcRenderer.invoke('window-is-maximized'),
  getDeviceInfo: () => ipcRenderer.invoke('get-device-info'),
  onMaximize: (cb) => ipcRenderer.on('window-maximized', cb),
  onUnmaximize: (cb) => ipcRenderer.on('window-unmaximized', cb),
  removeAllWindowListeners: () => {
    ipcRenderer.removeAllListeners('window-maximized');
    ipcRenderer.removeAllListeners('window-unmaximized');
  },
  updateMediaState: (state) => ipcRenderer.send('mpris-update', state),
  onMediaCommand: (cb) => {
    const handler = (_event, cmd) => cb(cmd);
    ipcRenderer.on('mpris-command', handler);
    return () => ipcRenderer.removeListener('mpris-command', handler);
  },
});
