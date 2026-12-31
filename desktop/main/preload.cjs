const { contextBridge, ipcRenderer, webUtils } = require('electron')
const invoke = (name, ...args) => ipcRenderer.invoke(name, ...args)
contextBridge.exposeInMainWorld('desktop', {
  subscribe(fn) {
    const listener = (_, event) => fn(event)
    ipcRenderer.on('session', listener)
    invoke('ready')
    return () => ipcRenderer.removeListener('session', listener)
  },
  open: () => invoke('choose'),
  drop: (file) => {
    const path = webUtils.getPathForFile(file)
    if (path) return invoke('drop', path)
  },
  close: () => invoke('close-map'),
  reload: () => invoke('reload'),
  share: (id) => invoke('share', id),
  query: (id, query, ticket) => invoke('query', id, query, ticket),
  cancel: (id, ticket) => invoke('cancel', id, ticket),
})
