import { finish, guard, guardGates, owned, stayFinished } from './guard.mjs'
import { Refusal } from './refusal.mjs'
import { find, put, verify } from './store.mjs'
import { twinsIn } from './twins.mjs'

// Name and summary belong to the file itself.
function rename(data, { name = data.project, summary = data.summary, ...rest }) {
  const [unknown] = Object.keys(rest)
  if (unknown) throw Error(`project: ${unknown} is unknown. Use name, summary.`)
  Object.assign(data, { project: name, summary: summary ?? undefined })
  return { title: name }
}

// Entries count in the order of the file: phases one after another, and tasks of the same priority too.
export function move(data, part, id, before) {
  const list = data[part]
  const from = list.findIndex((entry) => entry.id === id)
  if (id === before || !list.some((entry) => entry.id === before))
    throw Error(`before has to name another entry of ${part}, but not "${before}".`)
  const [entry] = list.splice(from, 1)
  list.splice(
    list.findIndex((entry) => entry.id === before),
    0,
    entry
  )
}

const SHOWN = 8
// Take a step for every entry and say everything that is wrong at once. Otherwise somebody has to send a whole plan
// again for each mistake.
function each(items, step) {
  const faults = new Set()
  let kind = ''
  const done = items.map((item) => {
    try {
      return step(item)
    } catch (error) {
      faults.add(error.message)
      kind ||= error.kind ?? ''
    }
  })
  if (!faults.size) return done
  const more = faults.size - SHOWN
  const text = [...faults].slice(0, SHOWN).join(' ') + (more > 0 ? ` There are ${more} more faults.` : '')
  throw kind ? new Refusal(kind, text) : Error(text)
}

// Save one or many entries. They may name each other in any order.
export function save(data, view, me, items) {
  const project = view(data)
  const twins = twinsIn(project)
  const saved = each(items, (given) => {
    // Moving an entry changes no field of it.
    const item = given.before && given.id ? { ...given, fields: given.fields ?? {} } : given
    if (item.part === 'project') return { part: item.part, entry: rename(data, item.fields ?? {}) }
    guard(project, item)
    me.unchanged(project, item.part, item.id)
    // The guard only lets through what changes nothing here, so it keeps its author.
    if (owned.includes(item.part) && project.get(item.part, item.id))
      return { ...item, entry: find(data, item.part, item.id) }
    const fresh = !project.get(item.part, item.id)
    // Work that is written down when it is done already belongs to whoever says so.
    const fields =
      item.part === 'tasks' && item.fields.status === 'done'
        ? { ...item.fields, agent: me.id, done_at: new Date().toISOString() }
        : item.fields
    const entry = put(data, item.part, item.id, fields, me.id)
    return { ...item, entry, similar: fresh ? twins(item.part, entry) : [] }
  })
  const moves = new Map(saved.flatMap((item) => (item.before ? [[item.part + ' ' + item.entry.id, item]] : [])))
  // What an entry goes in front of takes its own place first.
  const settle = (key) => {
    const item = moves.get(key)
    if (!moves.delete(key)) return
    settle(item.part + ' ' + item.before)
    move(data, item.part, item.entry.id, item.before)
  }
  for (const key of [...moves.keys()]) settle(key)
  const after = view(data)
  const entries = saved.filter(({ part }) => part !== 'project')
  each(entries, ({ part, entry }) => verify(data, part, entry))
  each(entries, ({ part, fields, entry }) => {
    if ('status' in fields || (part === 'issues' && 'fix' in fields)) finish(after, part, entry.id)
    if (part === 'tasks') stayFinished(project, after, entry.id)
  })
  const moved = saved.some(
    ({ part, id, fields, before }) =>
      ['roadmap', 'tasks'].includes(part) &&
      project.get(part, id) &&
      (before || 'phase' in fields || 'parent' in fields)
  )
  if (moved) guardGates(project, after)
  return saved
}
