const { contextBridge, ipcRenderer } = require('electron');

const listen = (channel) => (callback) => { ipcRenderer.on(channel, (_event, detail) => callback(detail)); };

contextBridge.exposeInMainWorld('strata', {
  platform: process.platform,
  snapshot: () => ipcRenderer.invoke('snapshot'),
  status: () => ipcRenderer.invoke('status'),
  refresh: () => ipcRenderer.invoke('refresh'),
  openUsagePage: (tool) => ipcRenderer.invoke('usage-page', tool),
  settings: (patch) => ipcRenderer.invoke('settings', patch),
  exportCsv: (name, text) => ipcRenderer.invoke('export', { name, text }),
  onChanged: listen('changed'),
  onStatus: listen('status')
});
