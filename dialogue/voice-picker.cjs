'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('voicePicker', {
  volume: () => ipcRenderer.sendSync('skin:get-volume'),
  onVolume(callback) {
    const listener = (_event, level) => callback(level);
    ipcRenderer.on('skin:volume-changed', listener);
    return () => ipcRenderer.removeListener('skin:volume-changed', listener);
  },
  choose: field => ipcRenderer.invoke('voice-settings:choose', field),
});
