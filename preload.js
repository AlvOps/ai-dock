const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('dock', {
  send: (action, arg) => ipcRenderer.invoke('do', action, arg),
  on: (cb) => ipcRenderer.on('state', (_e, s) => cb(s)),
  onSettings: (cb) => ipcRenderer.on('settings', () => cb()),
  onWipe: (cb) => ipcRenderer.on('wipe', (_e, id) => cb(id))
});
