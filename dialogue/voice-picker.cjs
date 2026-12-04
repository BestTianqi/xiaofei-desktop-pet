'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('voicePicker', {
  choose: field => ipcRenderer.invoke('voice-settings:choose', field),
});
