import { unmetBy } from './direction.mjs'
import { missingFor } from './rules.mjs'
import { nameOf } from './schema.mjs'
import { put, verify } from './store.mjs'

// Fields that only make sense through the tools for tasks.
function guard(project, { part, id, fields }) {
  if (!part || !fields) throw Error('Every entry needs a part and fields.')
  if (['agents', 'sessions'].includes(part))
    throw Error(`The tools fill in ${part}. Use project_start and project_end.`)
  if (part === 'nodes' && !id) throw Error('Use the ID of the symbol in the code map as id.')
  if (part === 'discussions' && ('messages' in fields || 'outcome' in fields || 'status' in fields))
    throw Error('Use discuss to answer or to settle a discussion.')
  if (part !== 'tasks') return
  if ('claimed_at' in fields || 'agent' in fields) throw Error('Use task_claim to take a task.')
  if (project.get('tasks', id) && 'status' in fields) throw Error('Use task_report to change the status.')
  if (fields.status === 'doing') throw Error('Add the task first, then use task_claim.')
}

// Nothing counts as finished just because somebody says so.
const missing = {
  tasks: (project, task) => task.status === 'done' && missingFor(project, task),
  goals: (project, goal) => goal.status === 'done' && unmetBy(project, goal),
  requests: (project, request) =>
    request.status === 'done' &&
    (request.tasks ?? [])
      .map((id) => project.get('tasks', id))
      .filter((task) => task.status !== 'done')
      .map((task) => `Task ${task.id} "${nameOf(task)}" is not done.`),
  issues: (project, issue) =>
    issue.status === 'fixed' && !issue.fix && ['Say in fix what solved it, so that nobody has to search again.'],
}
export function finish(project, part, id) {
  const reasons = missing[part]?.(project, project.get(part, id)) || []
  if (reasons.length) throw Error(`${part} "${id}" is not finished yet. ${reasons.join(' ')}`)
}

// Name and summary belong to the file itself.
function rename(data, { name = data.project, summary = data.summary, ...rest }) {
  const [unknown] = Object.keys(rest)
  if (unknown) throw Error(`project: ${unknown} is unknown. Use name, summary.`)
  Object.assign(data, { project: name, summary: summary ?? undefined })
  return { title: name }
}

// Entries count in the order of the file: phases one after another, and tasks of the same priority too.
function move(data, part, id, before) {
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

// Save one or many entries. They may name each other in any order.
export function save(data, view, by, items) {
  const project = view(data)
  const saved = items.map((given) => {
    // Moving an entry changes no field of it.
    const item = given.before && given.id ? { ...given, fields: given.fields ?? {} } : given
    if (item.part === 'project') return { part: item.part, entry: rename(data, item.fields ?? {}) }
    guard(project, item)
    return { ...item, entry: put(data, item.part, item.id, item.fields, by) }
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
  for (const { part, fields, entry } of saved) {
    if (part === 'project') continue
    verify(data, part, entry)
    if ('status' in fields) finish(after, part, entry.id)
  }
  return saved
}
