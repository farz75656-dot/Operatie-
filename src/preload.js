const { contextBridge, ipcRenderer } = require('electron');

function on(channel, cb) {
  const fn = (_e, payload) => cb(payload);
  ipcRenderer.on(channel, fn);
  return () => ipcRenderer.removeListener(channel, fn);
}

contextBridge.exposeInMainWorld('lockin', {
  getState: () => ipcRenderer.invoke('state:get'),
  updateSettings: (patch) => ipcRenderer.invoke('settings:update', patch),
  updateProfile: (patch) => ipcRenderer.invoke('profile:update', patch),
  previewSession: (opts) => ipcRenderer.invoke('session:preview', opts),
  startSession: (opts) => ipcRenderer.invoke('session:start', opts),
  pause: () => ipcRenderer.invoke('session:pause'),
  resume: () => ipcRenderer.invoke('session:resume'),
  skipBreak: () => ipcRenderer.invoke('session:skipBreak'),
  stop: (phrase) => ipcRenderer.invoke('session:stop', { phrase }),
  listApps: () => ipcRenderer.invoke('apps:list'),
  chat: (text) => ipcRenderer.invoke('chat:send', text),
  setApiKey: (key) => ipcRenderer.invoke('ai:setKey', key),
  testAi: (key, model) => ipcRenderer.invoke('ai:test', { key, model }),
  clearBlocked: () => ipcRenderer.invoke('blocked:clear'),
  fixInternet: () => ipcRenderer.invoke('internet:fix'),
  resetStats: () => ipcRenderer.invoke('stats:reset'),
  quit: (phrase) => ipcRenderer.invoke('app:quit', { phrase }),
  greet: () => ipcRenderer.invoke('greet'),
  win: {
    minimize: () => ipcRenderer.send('win:minimize'),
    maximize: () => ipcRenderer.send('win:maximize'),
    close: () => ipcRenderer.send('win:close')
  },
  buddy: {
    ignoreMouse: (v) => ipcRenderer.send('buddy:ignoreMouse', v),
    moveBy: (dx, dy) => ipcRenderer.send('buddy:moveBy', { dx, dy }),
    moved: () => ipcRenderer.send('buddy:moved'),
    focus: () => ipcRenderer.send('buddy:focus'),
    poke: () => ipcRenderer.send('buddy:poke'),
    hide: () => ipcRenderer.send('buddy:hide'),
    openMain: () => ipcRenderer.send('app:showMain')
  },
  on
});
