const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  state: () => ipcRenderer.invoke('state'),
  refresh: () => ipcRenderer.invoke('refresh'),
  saveSettings: (s) => ipcRenderer.invoke('save-settings', s),
  setDone: (id, done) => ipcRenderer.invoke('set-done', { id, done }),
  createTodo: (input) => ipcRenderer.invoke('create-todo', input),
  decisions: (id) => ipcRenderer.invoke('decisions', id),
  work: (action) => ipcRenderer.invoke('work', action),
  open: (url) => ipcRenderer.send('open', url),
  openUpdate: () => ipcRenderer.send('open-update'),
  togglePopup: () => ipcRenderer.send('toggle-popup'),
  hidePopup: () => ipcRenderer.send('hide-popup'),
  iconHover: (over) => ipcRenderer.send('icon-hover', over),
  onState: (fn) => ipcRenderer.on('state', (_e, s) => fn(s)),
  onBubble: (fn) => ipcRenderer.on('bubble', (_e, t) => fn(t)),
});
