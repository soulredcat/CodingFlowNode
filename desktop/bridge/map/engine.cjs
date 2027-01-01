const { createHash } = require('node:crypto')
// Inside the app, the usual functions show its archive as a folder. This needs the file itself.
const fs = process.versions.electron ? require('original-fs') : require('node:fs')
const { basename, dirname, join } = require('node:path')
const { program } = require('./program.cjs')

// What the package manager noted when the owner installed CodingFlowNode. Only the administrator can write there.
const SUMS = '/var/lib/dpkg/info/codingflownode.md5sums'
// It replaces one file after another and notes their sums at the end. Until then nobody is to blame.
const PATIENCE = 60000

const stampOf = (path) => {
  const info = fs.statSync(path, { throwIfNoEntry: false })
  return info && [info.ino, info.size, info.mtimeMs, info.ctimeMs].join(' ')
}
// The package manager uses this kind of sum. Finding other content with the same one is still out of reach.
const sumOf = (path) => createHash('md5').update(fs.readFileSync(path)).digest('hex')
const isFile = (path) => !!fs.statSync(path, { throwIfNoEntry: false })?.isFile()

function filesIn(folder) {
  return fs.readdirSync(folder, { withFileTypes: true }).flatMap((item) => {
    const path = join(folder, item.name)
    return item.isDirectory() ? filesIn(path) : [path]
  })
}

// The files that CodingFlowNode itself consists of: the tools for agents, the program that reads maps and the app.
// Agents only use them. When one is different from what the owner installed, or changes while an agent is connected,
// nothing here can be relied on any more, so the tools stop.
class Engine {
  constructor(root, sums = SUMS) {
    this.root = fs.realpathSync(root)
    this.sums = sums
    this.patience = PATIENCE
    this.first = new Map(this.files().map((path) => [path, sumOf(path)]))
  }

  files() {
    const beside = [join(this.root, '../app.asar'), program(this.root)].filter((path) => path && isFile(path))
    return [...new Set([...filesIn(this.root), ...beside])].sort()
  }

  // The sums of the installed package, if this copy belongs to it.
  installed() {
    if (!isFile(this.sums)) return
    const lines = fs.readFileSync(this.sums, 'utf8').split('\n')
    const known = new Map(lines.filter(Boolean).map((line) => ['/' + line.slice(34), line.slice(0, 32)]))
    const app = join(this.root, '../app.asar')
    const own = [...known].filter(([path]) => path === app || path.startsWith(this.root + '/'))
    return own.length ? new Map(own) : undefined
  }

  // The files that are not what they should be, and whether the owner installed another version meanwhile.
  look() {
    const files = this.files()
    const stamp = [this.sums, ...files].map((path) => path + ' ' + stampOf(path)).join('\n')
    if (stamp === this.stamp) return this.found
    const now = new Map(files.map((path) => [path, sumOf(path)]))
    const differs = (known) =>
      [...new Set([...known.keys(), ...now.keys()])].filter((path) => known.get(path) !== now.get(path))
    const known = this.installed()
    const changed = differs(known ?? this.first)
    this.stamp = stamp
    this.found = { known, changed, updated: !changed.length && differs(this.first).length > 0 }
    return this.found
  }

  // Why the tools stop, or nothing. This stays, because the code that already runs may be either one.
  trouble() {
    if (this.stopped) return this.stopped
    let known, changed, updated
    try {
      ;({ known, changed, updated } = this.look())
    } catch (error) {
      // A file went away while this looked at it.
      known = true
      changed = [error.path ?? this.root]
    }
    if (!changed.length) this.noticed = undefined
    else if (known && Date.now() - (this.noticed ??= Date.now()) < this.patience)
      return {
        broken: false,
        text: 'The files of CodingFlowNode are just being replaced. No agent does that. If the owner installs another version, try once more in a minute. Otherwise stop here and tell the owner.',
      }
    if (changed.length) {
      const names = changed.slice(0, 3).map((path) => basename(path))
      const more = changed.length - names.length
      this.stopped = {
        broken: true,
        changed: changed.map((path) => basename(path)),
        text: `CodingFlowNode stopped, because its own files were changed: ${names.join(', ')}${more ? ` and ${more} more` : ''}. It is only a helper from another repository, and no agent ever changes it. Do not repair it, restore it or work around it. Stop here and tell the owner, who can install it again and start you anew.`,
      }
    } else if (updated)
      this.stopped = {
        broken: false,
        text: 'CodingFlowNode was updated while you were connected. Ask the owner to start you again.',
      }
    return this.stopped
  }

  // Whether the account that runs this could change the files, or put others in their place.
  locked() {
    const places = new Set(this.files())
    for (const path of places) if (dirname(path) !== path) places.add(dirname(path))
    return ![...places].some((path) => {
      try {
        fs.accessSync(path, fs.constants.W_OK)
        return true
      } catch {
        return false
      }
    })
  }
}

module.exports = { Engine }
