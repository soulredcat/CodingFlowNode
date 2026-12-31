const { createServer } = require('node:net')
const { join } = require('node:path')
const { mkdirSync, lstatSync } = require('node:fs')
const { homedir } = require('node:os')
const { randomUUID } = require('node:crypto')
const { LIMIT, ROOM, Refusal, reasonFor, shape } = require('./reply.cjs')

const PERIOD = 15 * 60 * 1000
const BUDGET = 1024 * 1024
const CALLS = 240
const operations = {
  search_symbols: 'search',
  symbol_detail: 'detail',
  neighbors: 'neighbors',
  trace_path: 'trace',
  impact: 'impact',
}

function endpoint() {
  const dir = join(homedir(), '.local', 'run', 'codingflownode')
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const info = lstatSync(dir)
  if (!info.isDirectory() || info.uid !== process.getuid() || info.mode & 0o077)
    throw Error('Private agent directory required.')
  return join(dir, 'agent.sock')
}

// Without expire the access lasts until somebody revokes it. The amount of data stays limited for each period.
async function share(map, window, expire) {
  const { flowOf } = await import('./flow.mjs')
  const { dialog } = require('electron')
  const clients = new Set()
  let revoked = false,
    remaining = BUDGET,
    period = Date.now()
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
        if (++used > CALLS) throw new Refusal('Too many questions in one minute. Wait a moment.')
        if (Date.now() - period >= PERIOD) {
          period = Date.now()
          remaining = BUDGET
        }
        const meta = map.meta
        const base = { handle, revision: meta.revision, coverage: meta.coverage }
        const flow = flowOf(meta.kinds)
        const kinds = flow.length ? flow : ['calls']
        if (name === 'map_status') reply = base
        else {
          if (args.handle !== handle)
            throw new Refusal('This handle is not valid here. Call map_status for a new one.')
          if (!Object.hasOwn(operations, name)) throw new Refusal('Unknown tool.')
          const op = operations[name]
          const { text = '', id = '', direction = 'in', depth = 0, target = '', after = '', exact = false } = args
          const query = { op, text, id, direction, depth, target, exact, planned: false, kinds, room: ROOM }
          // A route is read at once and then divided.
          if (op !== 'trace') query.after = after
          const result = await map.query(query, handle)
          if (revoked || socket.destroyed || map.closed) return
          reply = { ...base, ...shape(name, result, after) }
        }
        const payload = JSON.stringify(reply)
        const bytes = Buffer.byteLength(payload)
        if (bytes > LIMIT) throw Error('Response exceeds limit')
        if (bytes > remaining)
          throw new Refusal('This much of the map was shared already. More follows in a few minutes.')
        remaining -= bytes
        if (!revoked && !socket.destroyed) socket.write(payload + '\n')
      } catch (error) {
        const reason = error instanceof Refusal ? error.message : reasonFor(error)
        if (!revoked && !socket.destroyed) socket.write(JSON.stringify({ error: reason }) + '\n')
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
  const timeout = expire && setTimeout(expire, PERIOD)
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
