const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('workbench', {
  volume: () => ipcRenderer.sendSync('skin:get-volume'),
  onVolume(callback) {
    const listener = (_event, level) => callback(level);
    ipcRenderer.on('skin:volume-changed', listener);
    return () => ipcRenderer.removeListener('skin:volume-changed', listener);
  },
  setVolume: level => ipcRenderer.send('skin:set-volume', level),
  close: () => ipcRenderer.send('workbench:close'),
  openChat: id => ipcRenderer.invoke('workbench:open-chat', id),
  manageChat: (action, id, label) => ipcRenderer.invoke('workbench:manage-chat', action, id, label),
  onEraseDraft(callback) {
    ipcRenderer.on('workbench:erase-draft', async (event, {pet, id}) => {
      const [reply] = event.ports;
      try { await callback(pet, id); reply.postMessage(true); }
      catch { reply.postMessage(false); }
      finally { reply.close(); }
    });
  },
  history: () => ipcRenderer.invoke('workbench:history'),
  acquirePlayer: turn => ipcRenderer.invoke('workbench:acquire-player', turn),
  releasePlayer: turn => ipcRenderer.send('workbench:release-player', turn),
  onWindows(callback) { ipcRenderer.on('workbench:windows', (_event, id, entries) => callback(id, entries)); },
  onVoiceChanged(callback) { ipcRenderer.on('workbench:voice-changed', (_event, enabled) => callback(enabled)); },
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
  onView(callback) { ipcRenderer.on('workbench:view', (_event, ...args) => callback(...args)); },
});
