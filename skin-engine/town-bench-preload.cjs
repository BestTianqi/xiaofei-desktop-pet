const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('workbench', {
  close: () => ipcRenderer.send('workbench:close'),
  resize: (phase, edge) => ipcRenderer.send('workbench:resize', phase, edge),
  select: (indices, expected) => ipcRenderer.send('workbench:select', indices, expected),
  settings: section => ipcRenderer.send('workbench:settings', section),
  aiReady: () => ipcRenderer.invoke('workbench:ai-ready'),
  scenes: () => ipcRenderer.invoke('workbench:scenes'),
  chat: (text, images, id) => ipcRenderer.invoke('workbench:chat', text, images, id),
  onDelta(callback) { ipcRenderer.on('workbench:delta', (_event, id, text) => callback(id, text)); },
  voiceEnabled: enabled => ipcRenderer.invoke('workbench:voice-enabled', enabled),
  dialogue: (id, phase, text, duration) => ipcRenderer.send('workbench:dialogue', id, phase, text, duration),
  clipExpression: (id, clip) => ipcRenderer.send('workbench:clip-expression', id, clip),
  speak: text => ipcRenderer.invoke('skin:speak-reply', text),
  onItems(callback) { ipcRenderer.on('workbench:items', (_event, items) => callback(items)); },
  onView(callback) { ipcRenderer.on('workbench:view', (_event, view, tab, id, petId) => callback(view, tab, id, petId)); },
});
