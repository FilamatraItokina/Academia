const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('academiaStartup', {
  getInitialConfig: () => ipcRenderer.invoke('startup:get-config'),
  checkPort: (port) => ipcRenderer.invoke('startup:check-port', port),
  confirmStart: (payload) => ipcRenderer.invoke('startup:confirm-start', payload),
});
