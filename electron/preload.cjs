const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('academiaDesktop', {
  isDesktop: true,
  runtime: 'electron',
  getBackendUrl: () => ipcRenderer.invoke('desktop:get-backend-url'),
  getDesktopInfo: () => ipcRenderer.invoke('desktop:get-info'),
  saveBinaryFile: (defaultFileName, bytes) =>
    ipcRenderer.invoke('desktop:save-binary-file', { defaultFileName, bytes }),
});
