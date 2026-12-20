const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('academiaStartup', {
  getInitialConfig: () => ipcRenderer.invoke('startup:get-config'),
  checkPort: (port, shareOnLan) => ipcRenderer.invoke('startup:check-port', port, shareOnLan),
  getLanAddresses: (port) => ipcRenderer.invoke('startup:get-lan-addresses', port),
  testRemote: (url) => ipcRenderer.invoke('startup:test-remote', url),
  confirmStart: (payload) => ipcRenderer.invoke('startup:confirm-start', payload),
});
