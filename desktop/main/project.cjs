const { unwatchFile, watchFile } = require('node:fs')
const { lstat, readFile } = require('node:fs/promises')
const { basename } = require('node:path')
const { besideMap } = require('../bridge/project/place.cjs')
const { settled, stampOf } = require('./files.cjs')

// The project file next to the open map. Agents write it, so it may appear or change at any time. The window checks
// and shows its text.
class ProjectFile {
  constructor(map, notify) {
    this.path = besideMap(map)
    this.notify = notify
    this.state = { name: basename(this.path) }
  }

  async open() {
    await this.load(await stampOf(this.path))
    this.changed = () => void this.update()
    watchFile(this.path, { interval: 1000, persistent: false }, this.changed)
    this.changed()
  }

  async load(stamp) {
    this.stamp = stamp
    const { name } = this.state
    if (!stamp) return
    try {
      const info = await lstat(this.path)
      if (!info.isFile()) throw Error('The project file has to be a regular file.')
      const { LIMIT } = await import('../bridge/project/schema.mjs')
      if (info.size > LIMIT) throw Error(`The project file is larger than ${LIMIT / 1048576} MiB.`)
      this.state = { name, text: await readFile(this.path, 'utf8'), updated: info.mtimeMs }
    } catch (error) {
      this.state = { ...this.state, error: error.message }
    }
  }

  update() {
    this.updating ??= this.renew().finally(() => (this.updating = undefined))
    return this.updating
  }

  async renew() {
    for (;;) {
      if (!this.closed && !(await stampOf(this.path)) && !this.stamp) return
      const stamp = await settled(this.path, () => this.closed)
      // A removed file leaves its last version on screen.
      if (this.closed || !stamp || stamp === this.stamp) return
      await this.load(stamp)
      if (!this.closed) this.notify()
    }
  }

  close() {
    this.closed = true
    if (this.changed) unwatchFile(this.path, this.changed)
  }
}

module.exports = { ProjectFile }
