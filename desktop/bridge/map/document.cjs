const { randomUUID } = require('node:crypto')
const { execFile } = require('node:child_process')
const { existsSync, mkdtempSync, rmSync, unwatchFile, watchFile, writeFileSync } = require('node:fs')
const { lstat, open } = require('node:fs/promises')
const { setPriority } = require('node:os')
const { basename, join } = require('node:path')
const { baseOf, isProject } = require('../project/place.cjs')
const { pause, settled, stampOf } = require('./files.cjs')
const { ProjectFile } = require('./project.cjs')
const { Reader } = require('./reader.cjs')

async function isPacked(path) {
  const info = await lstat(path).catch(() => undefined)
  if (!info) throw Error('The file does not exist.')
  if (!info.isFile()) throw Error('Choose a regular file.')
  const file = await open(path)
  try {
    const { buffer } = await file.read(Buffer.alloc(16), 0, 16, 0)
    return buffer.toString('latin1') === 'SQLite format 3\0'
  } finally {
    await file.close()
  }
}

// The map that belongs to a file. A project may have none yet, and then the usual name is where it will appear.
const mapOf = (path) =>
  isProject(path)
    ? (['.cfn', '.json', '.scip'].map((end) => baseOf(path) + end).find(existsSync) ?? baseOf(path) + '.json')
    : path

// The file behind the open map. It is read again whenever it changes. A packed map is read in place, any other
// file through a packed copy that only this app uses.
class Document {
  id = randomUUID()
  version = 0
  closed = false

  constructor(binary, cache, path, notify) {
    Object.assign(this, { binary, cache, path: mapOf(path), notify, optional: isProject(path) })
    this.project = new ProjectFile(path, () => notify(undefined, true))
  }
  get meta() {
    return this.reader.meta
  }
  get audit() {
    return this.reader.audit
  }
  get name() {
    return this.stamp ? basename(this.path) : this.project.state.name
  }

  async open() {
    await this.project.open()
    if (this.optional && !this.project.stamp) throw Error('The file does not exist.')
    await this.load(await stampOf(this.path))
    this.changed = () => void this.update()
    watchFile(this.path, { interval: 1000, persistent: false }, this.changed)
    // Catch a change from before the first look.
    this.changed()
  }

  async load(stamp) {
    const absent = this.optional && !stamp
    const packed = !absent && (await isPacked(this.path))
    const folder = packed ? undefined : mkdtempSync(join(this.cache, 'cfn-map-'))
    let reader
    try {
      const path = packed ? this.path : join(folder, 'map.cfn')
      if (absent) {
        const map = { version: 1, project: basename(baseOf(this.path)), nodes: [], edges: [] }
        writeFileSync(join(folder, 'map.json'), JSON.stringify(map))
        await this.pack(join(folder, 'map.json'), path)
      } else if (!packed) await this.pack(this.path, path)
      if (this.closed) throw Error('Map closed.')
      reader = await Reader.open(this.binary, path, (source, error) => void this.report(source, error))
      if (reader.closed) throw Error('The map failed validation.')
      if (this.closed) throw Error('Map closed.')
    } catch (error) {
      reader?.close()
      if (folder) rmSync(folder, { recursive: true, force: true })
      throw error
    }
    const last = { reader: this.reader, folder: this.folder }
    Object.assign(this, { reader, folder, packed, stamp, updated: this.version ? Date.now() : undefined })
    this.version++
    last.reader?.close()
    if (last.folder) rmSync(last.folder, { recursive: true, force: true })
  }

  pack(source, target) {
    return new Promise((resolve, reject) => {
      this.packer = execFile(
        this.binary,
        [source, target],
        { env: { LANG: 'C.UTF-8' }, windowsHide: true, maxBuffer: 1024 * 1024 },
        (error, _, detail) => {
          const reason = detail.trim().replace(/^Map error: /, '')
          if (error) reject(Error(reason.slice(0, 400) || 'The map could not be prepared.'))
          else resolve()
        }
      )
      // Someone may be working with the last version while the next one is prepared.
      if (this.version && this.packer.pid) setPriority(this.packer.pid, 10)
    })
  }

  update() {
    this.updating ??= this.renew().finally(() => (this.updating = undefined))
    return this.updating
  }

  async renew() {
    for (;;) {
      const stamp = await settled(this.path, () => this.closed)
      if (this.closed || !stamp || stamp === this.stamp) return
      try {
        await this.load(stamp)
        this.notify()
      } catch (error) {
        // A slow writer may still be busy. Only a file that stays like this is worth a message.
        await pause(1500)
        if (this.closed) return
        if ((await stampOf(this.path)) !== stamp) continue
        this.stamp = stamp
        if (this.packed) this.fail(error.message)
        else this.notify('The new version could not be read. ' + error.message)
      }
    }
  }

  async report(source, error) {
    if (source !== this.reader || this.closed) return
    if (!error) return this.notify()
    // A packed map stops working when its file is replaced. The next version takes over.
    if ((await stampOf(this.path)) !== this.stamp) await this.update()
    if (source === this.reader && !this.closed) this.fail(error)
  }

  fail(message) {
    this.close()
    this.notify(message)
  }

  // With a version there is only an answer as long as that one is open.
  async query(query, ticket, version) {
    for (;;) {
      if (version !== undefined && version !== this.version) return
      const { reader } = this
      try {
        return await reader.query(query, ticket)
      } catch (error) {
        if (!reader.closed || this.closed) throw error
        // The file was replaced meanwhile, so ask its next version.
        if (reader === this.reader) await (this.updating ?? pause(50))
      }
    }
  }

  cancel(ticket) {
    this.reader.cancel(ticket)
  }

  async verified() {
    while (!this.closed && this.audit !== 'verified') await pause(100)
  }

  close() {
    this.closed = true
    if (this.changed) unwatchFile(this.path, this.changed)
    this.project.close()
    this.packer?.kill()
    this.reader?.close()
    if (this.folder) rmSync(this.folder, { recursive: true, force: true })
    this.folder = undefined
  }
}

module.exports = { Document, mapOf }
