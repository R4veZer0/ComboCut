const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('combocutDesktop', {
  isDesktop: true,
  checkForUpdates: () => ipcRenderer.invoke('updater:check'),
  downloadUpdate: () => ipcRenderer.invoke('updater:download'),
  installUpdate: () => ipcRenderer.invoke('updater:install'),
  getUpdateStatus: () => ipcRenderer.invoke('updater:status'),
  setUpdatePrefs: (prefs) => ipcRenderer.invoke('updater:setPrefs', prefs),
  openExternal: (url) => ipcRenderer.invoke('shell:openExternal', url),
  selectDirectory: (defaultPath) => ipcRenderer.invoke('dialog:selectDirectory', defaultPath),
  openFolder: (targetPath) => ipcRenderer.invoke('shell:openFolder', targetPath),
  getCaptureSources: () => ipcRenderer.invoke('desktop:getCaptureSources'),
  submitFeedback: (payload) => ipcRenderer.invoke('submit-feedback', payload),
  onUpdateStatus: (callback) => {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on('update-status', handler);
    return () => ipcRenderer.removeListener('update-status', handler);
  },
});
