const { contextBridge, ipcRenderer } = require('electron');

const listen = (channel) => (callback) => { ipcRenderer.on(channel, (_event, detail) => callback(detail)); };

contextBridge.exposeInMainWorld('strata', {
  platform: process.platform,
  snapshot: () => ipcRenderer.invoke('snapshot'),
  status: () => ipcRenderer.invoke('status'),
  refresh: () => ipcRenderer.invoke('refresh'),
  turns: (tool, ids) => ipcRenderer.invoke('turns', { tool, ids }),
  openUsagePage: (tool) => ipcRenderer.invoke('usage-page', tool),
  openDataFolder: () => ipcRenderer.invoke('data-folder'),
  importData: () => ipcRenderer.invoke('import-data'),
  settings: (patch) => ipcRenderer.invoke('settings', patch),
  exportCsv: (name, text) => ipcRenderer.invoke('export', { name, text }),
  saveImage: (name, bytes) => ipcRenderer.invoke('save-image', { name, bytes }),
  copyImage: (bytes) => ipcRenderer.invoke('copy-image', bytes),
  onChanged: listen('changed'),
  onStatus: listen('status')
});
