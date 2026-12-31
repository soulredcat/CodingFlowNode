const { spawn } = require('node:child_process')
const { randomUUID } = require('node:crypto')
const { createInterface } = require('node:readline')

class Reader {
  id = randomUUID()
  next = 0
  audit = 'checking'
  pending = new Map()
  closed = false

  static async open(binary, path, notify) {
    const session = new Reader()
    session.path = path
    session.child = spawn(binary, ['read', path], {
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
      env: { LANG: 'C.UTF-8' },
    })
    const child = session.child
    await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => fail('Opening the map timed out.'), 12000)
      function fail(message) {
        clearTimeout(timeout)
        if (session.closed) return
        session.close()
        if (!session.meta) reject(new Error(message))
        else notify(session, message)
      }
      child.on('error', () => fail('Reader unavailable. Rebuild the desktop application.'))
      child.stdin.on('error', () => fail('Reader disconnected.'))
      child.stderr.resume()
      child.once('exit', () => fail('The map could not be read. Check the file, version and storage.'))
      const lines = createInterface({ input: child.stdout })
      lines.on('line', (line) => {
        if (session.closed) return
        try {
          if (Buffer.byteLength(line) > 524288) throw Error()
          const event = JSON.parse(line)
          if (event.meta && !session.meta) {
            clearTimeout(timeout)
            session.meta = event.meta
            resolve()
          } else if (event.audit === false) fail('The map failed its integrity check. Choose a clean copy.')
          else if (event.audit === true) {
            session.audit = 'verified'
            notify(session)
          } else {
            const request = session.pending.get(event.seq)
            if (request) {
              session.pending.delete(event.seq)
              clearTimeout(request.timeout)
              if (event.error) request.reject(new Error(event.error))
              else request.resolve(event.result)
            }
          }
        } catch {
          fail('The reader returned invalid data.')
        }
      })
    })
    return session
  }

  query(query, ticket) {
    if (this.closed || this.pending.size >= 24) throw Error('Reader closed or busy. Try again.')
    const seq = ++this.next
    const line = JSON.stringify({ seq, query }) + '\n'
    if (Buffer.byteLength(line) > 32768) throw Error('Request exceeds limit.')
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => this.cancel(ticket), 6000)
      this.pending.set(seq, { resolve, reject, timeout, ticket })
      this.child.stdin.write(line)
    })
  }

  cancel(ticket) {
    for (const [seq, request] of this.pending) {
      if (request.ticket !== ticket) continue
      this.child.stdin.write(JSON.stringify({ cancel: seq }) + '\n')
      this.pending.delete(seq)
      clearTimeout(request.timeout)
      request.reject(Error('Request stopped.'))
    }
  }

  close() {
    this.closed = true
    for (const request of this.pending.values()) {
      clearTimeout(request.timeout)
      request.reject(Error('Map closed.'))
    }
    this.pending.clear()
    this.child.kill()
  }
}

module.exports = { Reader }
