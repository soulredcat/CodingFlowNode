const { app, BrowserWindow, dialog, ipcMain, Menu, session } = require('electron')
const { mkdirSync, rmSync } = require('node:fs')
const { dirname, join, resolve } = require('node:path')
const { pathToFileURL, fileURLToPath } = require('node:url')
const { Document } = require('../bridge/map/document.cjs')
const { Engine } = require('../bridge/map/engine.cjs')
const { share } = require('../bridge/server.cjs')

const root = join(__dirname, '../..')
const binary = app.isPackaged ? join(process.resourcesPath, 'bin/cfn-pack') : join(root, 'target/release/cfn-pack')
const client = app.isPackaged
  ? join(process.resourcesPath, 'bin/cfn-mcp')
  : join(root, 'desktop/bridge/client.cjs')
const engine = new Engine(dirname(client))
const page = pathToFileURL(join(root, 'build/web/index.html')).href
// Only one instance runs for each profile, so whatever is left here belongs to an earlier one.
const cache = join(app.getPath('userData'), 'open-maps')
let window,
  active,
  opening,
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
    project: project(),
    map: {
      id: active.id,
      follows: true,
      version: active.version,
      updated: active.updated,
      meta: active.meta,
      audit: active.audit,
      name: active.name,
      sharing: !!sharing,
    },
  }
}
// The path lets an agent find the project file that this window shows.
function project() {
  return {
    ...active.project.state,
    setup: { command: 'node', args: [client, active.project.path] },
    engine: { locked: engine.locked(), changed: engine.trouble()?.changed },
  }
}
function revoke() {
  sharing?.close()
  sharing = undefined
}
function clear() {
  serial++
  revoke()
  opening?.close()
  active?.close()
  opening = active = undefined
}
async function open(path) {
  if (!ready) {
    pending = path
    return
  }
  const token = ++serial
  revoke()
  opening?.close()
  send({ ...snapshot(), loading: true })
  const file = path.startsWith('file://') ? fileURLToPath(path) : resolve(path)
  const document = new Document(binary, cache, file, (error, work) => {
    if (document !== active) return
    if (work) return send({ project: project() })
    if (document.closed) {
      revoke()
      active = undefined
    }
    send({ ...snapshot(), error })
  })
  opening = document
  try {
    await document.open()
    if (document.closed) throw Error('The map failed validation.')
    if (token !== serial) return document.close()
    active?.close()
    active = document
    send(snapshot())
  } catch (e) {
    document.close()
    if (token === serial) send({ ...snapshot(), error: e.message })
  }
  if (opening === document) opening = undefined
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
      { name: 'Code map', extensions: ['json', 'cfn', 'scip'] },
      { name: 'All files', extensions: ['*'] },
    ],
  })
  if (!picked.canceled) await open(picked.filePaths[0])
}

async function launch() {
  rmSync(cache, { recursive: true, force: true })
  mkdirSync(cache, { recursive: true, mode: 0o700 })
  Menu.setApplicationMenu(null)
  // The copy buttons write plain text. Nothing else is allowed, reading the clipboard included.
  const allowed = (permission) => permission === 'clipboard-sanitized-write'
  session.defaultSession.setPermissionRequestHandler((_, permission, reply) => reply(allowed(permission)))
  session.defaultSession.setPermissionCheckHandler((_, permission) => allowed(permission))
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
      message: 'Allow a coding agent to query this map?',
      detail:
        'The agent can read symbol IDs, names and relationships, also after this file changes. Its model may send data off device. Each client needs approval. Close the map or revoke access at any time.',
      buttons: ['Cancel', 'For 15 minutes', 'Until I revoke it'],
      defaultId: 0,
      cancelId: 0,
    })
    if (!answer.response || active !== current || sharing) return
    const expire = () => {
      if (sharing !== grant) return
      revoke()
      send(snapshot())
    }
    const grant = await share(current, window, answer.response === 1 ? expire : undefined)
    if (active !== current || sharing) {
      grant.close()
      return
    }
    sharing = grant
    send(snapshot())
    await dialog.showMessageBox(window, {
      title: 'Connect a coding agent',
      message: 'Add a local stdio MCP server to your agent.',
      detail:
        'Command: node\nArgument: ' +
        client +
        '\n\nKeep this window open until setup is complete. ' +
        (answer.response === 1 ? 'Access expires in 15 minutes.' : 'Access ends when you press Revoke.'),
    })
  })
  await window.loadURL(page)
}
