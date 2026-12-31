import { randomUUID } from 'node:crypto'
import {
  closeSync,
  openSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { basename } from 'node:path'
import place from './place.cjs'
import { links } from './rules.mjs'
import { LIMIT, check, parse, sections } from './schema.mjs'

const STALE = 10000
const wait = (time) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, time)

// Several agents write to one file. Each change reads the latest version, holds a lock for a few milliseconds and
// replaces the file at once, so nobody sees half of it or loses what another one wrote.
export class Store {
  constructor(path) {
    this.path = place.besideMap(path)
  }

  // A link keeps pointing to the file that is replaced.
  target() {
    try {
      return realpathSync(this.path)
    } catch {
      return this.path
    }
  }

  source() {
    try {
      if (statSync(this.path).size > LIMIT) throw Error('The project file is larger than 4 MiB.')
      return readFileSync(this.path, 'utf8')
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
      const project = place.baseOf(basename(this.path)) || 'project'
      return JSON.stringify({ version: 1, project })
    }
  }

  read() {
    return parse(this.source())
  }

  // The same view of data that is still being changed.
  view(data) {
    return parse(JSON.stringify(data))
  }

  locked(work) {
    const lock = this.target() + '.lock'
    const token = randomUUID()
    const held = () => {
      try {
        return readFileSync(lock, 'utf8')
      } catch {
        return ''
      }
    }
    for (const start = Date.now(); ;) {
      try {
        const file = openSync(lock, 'wx', 0o600)
        writeFileSync(file, token)
        closeSync(file)
        break
      } catch (error) {
        if (error.code === 'ENOENT') throw Error('The folder of the project file does not exist.')
        if (error.code !== 'EEXIST') throw error
      }
      // Its owner was stopped in the middle of a change. Whoever still held it notices before writing.
      if (Date.now() - (statSync(lock, { throwIfNoEntry: false })?.mtimeMs ?? Infinity) > STALE)
        rmSync(lock, { force: true })
      if (Date.now() - start > 2 * STALE) throw Error('Another program keeps the project file locked. Try again.')
      wait(5 + Math.random() * 20)
    }
    try {
      return work(() => held() === token)
    } finally {
      if (held() === token) rmSync(lock, { force: true })
    }
  }

  // Apply a change to the latest version. It gets the plain data and a readable view, and may throw to cancel.
  change(edit) {
    for (;;) {
      const answer = this.locked((owned) => {
        const source = this.source()
        const project = parse(source)
        const data = JSON.parse(source)
        const answer = edit(data, project)
        const next = JSON.stringify(data, null, 2) + '\n'
        if (Buffer.byteLength(next) > LIMIT)
          throw Error('The project file would exceed 4 MiB. Remove old entries first.')
        parse(next)
        const target = this.target()
        const draft = target + '.' + randomUUID().slice(0, 8) + '.tmp'
        try {
          const mode = (statSync(target, { throwIfNoEntry: false })?.mode ?? 0o644) & 0o777
          writeFileSync(draft, next, { mode, flag: 'wx' })
          if (!owned()) return
          renameSync(draft, target)
        } finally {
          rmSync(draft, { force: true })
        }
        return { answer }
      })
      if (answer) return answer.answer
    }
  }
}

// IDs are short and say what they stand for: task12, gate3.
export function nextId(entries, section) {
  const { one } = sections[section]
  const used = entries.map(({ id }) => (id.startsWith(one) ? Number(id.slice(one.length)) : 0))
  return one + (Math.max(0, ...used.filter(Number.isSafeInteger)) + 1)
}

// Add an entry or change some of its fields. A field set to null goes away.
export function put(data, section, id, fields, by) {
  if (!Object.hasOwn(sections, section)) throw Error('Unknown part. Use ' + Object.keys(sections).join(', ') + '.')
  const known = Object.entries(fields).filter(([, value]) => value !== undefined && value !== null)
  check(section, { id, ...Object.fromEntries(known) }, true)
  const entries = (data[section] ??= [])
  const now = new Date().toISOString()
  let entry = id === undefined ? undefined : entries.find((item) => item.id === id)
  const added = !entry
  if (!entry) {
    entry = { id: id ?? nextId(entries, section), created_at: now }
    entries.push(entry)
  }
  for (const [key, value] of Object.entries(fields))
    if (value === null) delete entry[key]
    else if (value !== undefined) entry[key] = value
  if (added && !entry.title && !entry.text) throw Error(`A new ${sections[section].one} needs a title.`)
  if (by) entry.by = by
  entry.updated_at = now
  return entry
}

// Every named entry has to exist, and nothing may lead back to itself.
export function verify(data, section, entry) {
  const find = (part, id) => data[part]?.find((item) => item.id === id)
  for (const link of links(section, entry))
    if (!find(link.section, link.id)) throw Error(`${link.key}: ${link.section} has no "${link.id}".`)
  for (const key of ['parent', 'needs', 'replaces']) {
    const todo = [entry[key] ?? []].flat()
    const seen = new Set()
    while (todo.length) {
      const id = todo.pop()
      if (id === entry.id) throw Error(`${key}: "${id}" would depend on itself.`)
      if (seen.has(id)) continue
      seen.add(id)
      todo.push(...[find(section, id)?.[key] ?? []].flat())
    }
  }
}

export function remove(data, section, id) {
  const place = data[section]?.findIndex((entry) => entry.id === id) ?? -1
  if (place < 0) throw Error(`${section} has no "${id}".`)
  const users = []
  for (const part of Object.keys(sections))
    for (const entry of data[part] ?? [])
      for (const link of links(part, entry))
        if (link.section === section && link.id === id) users.push(`${part} "${entry.id}"`)
  if (users.length) throw Error(`Still used by ${users.slice(0, 5).join(', ')}. Change those first.`)
  data[section].splice(place, 1)
}
