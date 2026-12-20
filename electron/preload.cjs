const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('academiaDesktop', {
  isDesktop: true,
  runtime: 'electron',
  getBackendUrl: () => ipcRenderer.invoke('desktop:get-backend-url'),
  getDesktopInfo: () => ipcRenderer.invoke('desktop:get-info'),
  getDesktopConfig: () => ipcRenderer.invoke('desktop:get-config'),
  saveDesktopConfig: (patch) => ipcRenderer.invoke('desktop:save-config', patch),
  checkPortAvailable: (port) => ipcRenderer.invoke('desktop:check-port', port),
  restartLocalServer: (port) => ipcRenderer.invoke('desktop:restart-server', port),
  getSecureToken: () => ipcRenderer.invoke('desktop:get-token'),
  setSecureToken: (token) => ipcRenderer.invoke('desktop:set-token', token),
  getSchoolDevice: () => ipcRenderer.invoke('desktop:get-school-device'),
  setSchoolDevice: (value) => ipcRenderer.invoke('desktop:set-school-device', value),
  readOfflineCache: (scopeKey) => ipcRenderer.invoke('desktop:read-cache', scopeKey),
  writeOfflineCache: (scopeKey, payload) =>
    ipcRenderer.invoke('desktop:write-cache', { scopeKey, payload }),
  clearOfflineCache: (scopeKey) => ipcRenderer.invoke('desktop:clear-cache', scopeKey),
  readOutbox: () => ipcRenderer.invoke('desktop:read-outbox'),
  writeOutbox: (items) => ipcRenderer.invoke('desktop:write-outbox', items),
  setWindowBranding: (branding) => ipcRenderer.invoke('desktop:set-branding', branding),
  saveBinaryFile: (defaultFileName, bytes) =>
    ipcRenderer.invoke('desktop:save-binary-file', { defaultFileName, bytes }),
});
