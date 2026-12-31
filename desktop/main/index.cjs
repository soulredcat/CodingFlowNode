const { app, BrowserWindow, dialog, ipcMain, Menu, session } = require('electron')
const { join, resolve, basename } = require('node:path')
const { pathToFileURL, fileURLToPath } = require('node:url')
const { Reader } = require('./reader.cjs')
const { share } = require('../bridge/server.cjs')

const root = join(__dirname, '../..')
const binary = app.isPackaged ? join(process.resourcesPath, 'bin/cfn-pack') : join(root, 'target/release/cfn-pack')
const page = pathToFileURL(join(root, 'build/web/index.html')).href
let window,
  active,
  sharing,
  ready = false,
  pending,
  serial = 0
function send(message) {
  if (ready && window && !window.isDestroyed()) window.webContents.send('session', message)
}
function snapshot() {
  if (!active) return { map: null }
  return {
    map: {
      id: active.id,
      meta: active.meta,
      audit: active.audit,
      name: basename(active.path),
      sharing: !!sharing,
    },
  }
}
function revoke() {
  sharing?.close()
  sharing = undefined
}
function clear() {
  serial++
  revoke()
  active?.close()
  active = undefined
}
async function open(path) {
  if (!ready) {
    pending = path
    return
  }
  const token = ++serial
  revoke()
  send({ ...snapshot(), loading: true })
  try {
    const reader = await Reader.open(
      binary,
      path.startsWith('file://') ? fileURLToPath(path) : resolve(path),
      (source, error) => {
        if (source !== active) return
        if (error) {
          revoke()
          active = undefined
        }
        send({ ...snapshot(), error })
      }
    )
    if (token !== serial) {
      reader.close()
      return
    }
    if (reader.closed) throw Error('The map failed validation.')
    active?.close()
    active = reader
    send(snapshot())
  } catch (e) {
    if (token === serial) send({ ...snapshot(), error: e.message })
  }
}
function argument(argv) {
  return argv.slice(app.isPackaged ? 1 : 2).find((arg) => !arg.startsWith('-'))
}
if (!app.requestSingleInstanceLock()) app.quit()
else {
  pending = argument(process.argv)
  app.on('second-instance', (_, argv, cwd) => {
    if (window?.isMinimized()) window.restore()
    window?.focus()
    const name = argument(argv)
    if (name) void open(name.startsWith('file://') ? name : resolve(cwd, name))
  })
  app.on('open-file', (e, path) => {
    e.preventDefault()
    void open(path)
  })
  app.on('window-all-closed', () => app.quit())
  app.on('before-quit', clear)
  app.whenReady().then(launch)
}

function handle(channel, fn) {
  ipcMain.handle(channel, (e, ...args) => {
    if (
      e.sender !== window.webContents ||
      e.senderFrame !== window.webContents.mainFrame ||
      e.senderFrame.url !== page
    )
      throw Error('Unauthorized window')
    return fn(...args)
  })
}

async function choose() {
  const picked = await dialog.showOpenDialog(window, {
    title: 'Open a code map',
    properties: ['openFile'],
    filters: [
      { name: 'CodingFlowNode map', extensions: ['cfn'] },
      { name: 'All files', extensions: ['*'] },
    ],
  })
  if (!picked.canceled) await open(picked.filePaths[0])
}

async function launch() {
  Menu.setApplicationMenu(null)
  session.defaultSession.setPermissionRequestHandler((_, __, reply) => reply(false))
  session.defaultSession.setPermissionCheckHandler(() => false)
  session.defaultSession.webRequest.onBeforeRequest(
    { urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] },
    (_, done) => done({ cancel: true })
  )
  window = new BrowserWindow({
    width: 1510,
    height: 940,
    minWidth: 680,
    minHeight: 500,
    backgroundColor: '#0b1120',
    title: 'CodingFlowNode',
    show: false,
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
      devTools: !app.isPackaged,
    },
  })
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-navigate', (e) => e.preventDefault())
  window.webContents.on('render-process-gone', () => {
    ready = false
    clear()
  })
  window.webContents.on('did-start-loading', () => {
    ready = false
    clear()
  })
  window.once('ready-to-show', () => window.show())
  handle('ready', () => {
    ready = true
    send(snapshot())
    if (pending) {
      const file = pending
      pending = undefined
      void open(file)
    }
  })
  handle('choose', choose)
  handle('drop', (path) => open(path))
  handle('reload', () => active && open(active.path))
  handle('close-map', () => {
    clear()
    send(snapshot())
  })
  handle('cancel', (id, ticket) => {
    if (active?.id === id) active.cancel(ticket)
  })
  handle('query', async (id, query, ticket) => {
    const current = active
    if (!current || current.id !== id) throw Error('Map changed.')
    const result = await current.query(query, ticket)
    if (active !== current) throw Error('Map changed.')
    return result
  })
  handle('share', async (id) => {
    const current = active
    if (!current || current.id !== id || current.audit !== 'verified') throw Error('Wait for verification.')
    if (sharing) {
      revoke()
      send(snapshot())
      return
    }
    const answer = await dialog.showMessageBox(window, {
      type: 'question',
      title: 'Read-only agent access',
      message: 'Allow a coding agent to query this map for 15 minutes?',
      detail:
        'The agent can read symbol IDs, names and relationships. Its model may send data off device. Each client needs approval. Close the map or revoke access at any time.',
      buttons: ['Cancel', 'Allow access'],
      defaultId: 0,
      cancelId: 0,
    })
    if (answer.response !== 1 || active !== current || sharing) return
    const grant = await share(current, window, () => {
      if (sharing === grant) {
        revoke()
        send(snapshot())
      }
    })
    if (active !== current || sharing) {
      grant.close()
      return
    }
    sharing = grant
    send(snapshot())
    const cli = app.isPackaged
      ? join(process.resourcesPath, 'bin/cfn-mcp')
      : join(root, 'desktop/bridge/client.cjs')
    await dialog.showMessageBox(window, {
      title: 'Connect a coding agent',
      message: 'Add a local stdio MCP server to your agent.',
      detail:
        'Command: node\nArgument: ' +
        cli +
        '\n\nKeep this window open until setup is complete. Access expires in 15 minutes.',
    })
  })
  await window.loadURL(page)
}
