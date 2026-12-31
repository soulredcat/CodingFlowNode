const { createServer } = require('node:net')
const { join } = require('node:path')
const { mkdirSync, lstatSync } = require('node:fs')
const { homedir } = require('node:os')
const { randomUUID } = require('node:crypto')

function endpoint() {
  const dir = join(homedir(), '.local', 'run', 'codingflownode')
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const info = lstatSync(dir)
  if (!info.isDirectory() || info.uid !== process.getuid() || info.mode & 0o077)
    throw Error('Private agent directory required.')
  return join(dir, 'agent.sock')
}

async function share(map, window, expire) {
  const { flowOf } = await import('./flow.mjs')
  const { dialog } = require('electron')
  const clients = new Set()
  let revoked = false,
    remaining = 1024 * 1024
  const server = createServer((socket) => {
    if (revoked || clients.size >= 2) return socket.destroy()
    const handle = randomUUID()
    clients.add(socket)
    socket.setEncoding('utf8')
    socket.on('error', () => socket.destroy())
    socket.on('close', () => {
      map.cancel(handle)
      clients.delete(socket)
    })
    let busy = false,
      buffer = '',
      approved = false,
      used = 0,
      start = Date.now()
    socket.on('data', async (data) => {
      buffer += data
      if (buffer.length > 16384 || busy) return socket.destroy()
      if (!buffer.includes('\n')) return
      busy = true
      let reply
      try {
        const { name, args } = JSON.parse(buffer)
        buffer = ''
        if (!approved) {
          const ask = await dialog.showMessageBox(window, {
            title: 'Agent connection',
            message: 'Approve this local MCP client?',
            detail:
              'Match code ' +
              handle.slice(0, 8) +
              ' only when you started the local client. Access is read-only and restricted to the active map.',
            buttons: ['Reject', 'Approve'],
            defaultId: 0,
            cancelId: 0,
          })
          if (ask.response !== 1) return socket.destroy()
          approved = true
        }
        // The file may have changed since access was given.
        await map.verified()
        if (revoked || map.closed || socket.destroyed) return socket.destroy()
        if (Date.now() - start >= 60000) {
          start = Date.now()
          used = 0
        }
        if (++used > 60 || remaining <= 0) throw Error()
        const meta = map.meta
        const base = { handle, revision: meta.revision, coverage: meta.coverage }
        const flow = flowOf(meta.kinds)
        const kinds = flow.length ? flow : ['calls']
        if (name === 'map_status') reply = base
        else {
          if (args.handle !== handle) throw Error()
          const op = {
            search_symbols: 'search',
            symbol_detail: 'detail',
            neighbors: 'neighbors',
            trace_path: 'trace',
            impact: 'impact',
          }[name]
          if (typeof op !== 'string') throw Error()
          const { text = '', id = '', direction = 'in', depth = 0, target = '', after = '', exact = false } = args
          const query = { op, text, id, direction, depth, target, after, exact, planned: false, kinds }
          // A reply holds less than a page of the app.
          if (name === 'impact') query.room = 20000
          if (name === 'trace_path' && !target) throw Error()
          const result = await map.query(query, handle)
          if (revoked || socket.destroyed || map.closed) return
          reply = {
            ...base,
            ...result,
            nodes: result.nodes.map(({ id, label, type }) => ({ id, label, type })),
            areas: undefined,
            edges: result.edges.map(({ from, to, type, evidence }) => ({ from, to, type, evidence })),
          }
        }
        const payload = JSON.stringify(reply)
        const bytes = Buffer.byteLength(payload)
        if (bytes > 32768 || bytes > remaining) throw Error()
        remaining -= bytes
        if (!revoked && !socket.destroyed) socket.write(payload + '\n')
      } catch {
        if (!revoked && !socket.destroyed)
          socket.write('{"error":"Request denied or result too large. Check the handle and narrow the query."}\n')
      } finally {
        busy = false
      }
    })
    socket.write(JSON.stringify({ code: handle.slice(0, 8) }) + '\n')
  })
  await new Promise((ok, fail) => {
    server.once('error', fail)
    server.listen(endpoint(), ok)
  })
  const timeout = setTimeout(expire, 15 * 60 * 1000)
  return {
    close() {
      revoked = true
      clearTimeout(timeout)
      for (const client of clients) client.destroy()
      server.close()
    },
  }
}
module.exports = { share }
