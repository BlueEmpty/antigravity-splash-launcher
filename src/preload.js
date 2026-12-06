const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('launcherAPI', {
  getInitialState: () => ipcRenderer.invoke('splash:getInitialState'),
  requestReveal: () => ipcRenderer.send('splash:prepareReveal'),
  notifyFinished: () => ipcRenderer.send('splash:finished'),
  onWindowMode: (cb) => {
    const fn = (_ev, state) => cb(state);
    ipcRenderer.on('window:mode', fn);
    return () => ipcRenderer.removeListener('window:mode', fn);
  }
});
