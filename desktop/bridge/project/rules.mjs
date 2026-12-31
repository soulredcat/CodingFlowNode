import { nameOf, sections } from './schema.mjs'
/** @typedef {import('./schema.mjs').Project} Project @typedef {import('./schema.mjs').Entry} Entry */

// The other entries that the fields of this one name.
/** @param {string} section @param {Entry} entry @returns {Generator<{ key: string, section: import('./schema.mjs').Section, id: string }>} */
export function* links(section, entry) {
  for (const [key, kind] of Object.entries(sections[section].fields)) {
    if (typeof kind !== 'string' || !kind.startsWith('@') || entry[key] === undefined) continue
    for (const id of [entry[key]].flat()) yield { key, section: kind.slice(1).replace('*', ''), id }
  }
}

const time = (value) => (value ? Date.parse(value) : 0)

// Whether a part of the map, for example a folder, holds a symbol. Most IDs continue the ID of what holds them.
export const covers = (part, id) => id === part || (id.startsWith(part) && !/^[\w-]/.test(id.slice(part.length)))

const touches = (parts = [], ids = []) =>
  parts.some((part) => ids.some((id) => covers(part, id) || covers(id, part)))

// Everything in a list that belongs to a task, either by name or through the symbols it works on.
/** @param {Entry[]} entries @param {Entry} task */
export const about = (entries, task) =>
  entries.filter((entry) => entry.tasks?.includes(task.id) || touches(entry.nodes, task.nodes))

/** @param {Project} p @param {Entry} task @returns {Entry[]} */
export const gatesOf = (p, task) =>
  p
    .list('gates')
    .filter(
      (gate) =>
        gate.applies === 'task' &&
        (gate.tasks || gate.stage
          ? gate.tasks?.includes(task.id) || (gate.stage && gate.stage === task.stage)
          : true)
    )

/** @param {Project} p @param {string} stage @returns {Entry[]} */
export const gatesAfter = (p, stage) =>
  p.list('gates').filter((gate) => gate.applies === 'stage' && (gate.stage ?? stage) === stage)

// The newest result decides. Evidence from before a task was claimed belongs to earlier work.
/** @returns {'open' | 'passed' | 'failed'} */
function verdict(evidence, since = 0) {
  let last
  for (const entry of evidence)
    if (entry.result !== 'info' && time(entry.created_at) >= since)
      if (!last || time(entry.created_at) >= time(last.created_at)) last = entry
  return /** @type {'passed' | 'failed' | undefined} */ (last?.result) ?? 'open'
}

/** @param {Project} p @param {Entry} gate @param {{ task?: Entry, stage?: string }} place */
export const stateOf = (p, gate, { task, stage }) =>
  verdict(
    p
      .list('evidence')
      .filter(
        (entry) => entry.gate === gate.id && (task ? entry.tasks?.includes(task.id) : entry.stage === stage)
      ),
    task && time(task.claimed_at)
  )

// How well a finished task is supported: by passed evidence, by a failed one, or by nothing but its status.
/** @param {Project} p @param {Entry} task @returns {'proven' | 'failed' | 'claimed'} */
export function proofOf(p, task) {
  const evidence = p.list('evidence').filter((entry) => entry.tasks?.includes(task.id))
  // Two kinds of checks may disagree, so each one has to end well.
  const checks = Map.groupBy(evidence, (entry) => entry.gate ?? entry.kind)
  const verdicts = [...checks.values()].map((entries) => verdict(entries))
  return verdicts.includes('failed') ? 'failed' : verdicts.includes('passed') ? 'proven' : 'claimed'
}

// Why nobody should start a task yet.
/** @param {Project} p @param {Entry} task @returns {string[]} */
export function waitsFor(p, task) {
  const reasons = []
  for (const id of task.needs ?? []) {
    const need = p.get('tasks', id)
    if (need?.status !== 'done') reasons.push(`Task ${id}${need ? ' "' + nameOf(need) + '"' : ''} is not done.`)
  }
  const stages = p.list('roadmap').map((stage) => stage.id)
  for (const stage of stages.slice(0, Math.max(0, stages.indexOf(task.stage ?? ''))))
    for (const gate of gatesAfter(p, stage))
      if (stateOf(p, gate, { stage }) !== 'passed')
        reasons.push(`Gate ${gate.id} "${nameOf(gate)}" of stage ${stage} has not passed.`)
  return reasons
}

// Why a task cannot count as done yet.
/** @param {Project} p @param {Entry} task @returns {string[]} */
export function missingFor(p, task) {
  const steps = (task.steps ?? []).filter((step) => !step.done).map((step) => `Step "${step.text}" is open.`)
  const parts = p.list('tasks').filter((part) => part.parent === task.id && part.status !== 'done')
  const gates = gatesOf(p, task).filter((gate) => stateOf(p, gate, { task }) !== 'passed')
  return [
    ...steps,
    ...parts.map((part) => `Subtask ${part.id} "${nameOf(part)}" is not done.`),
    ...gates.map(
      (gate) => `Gate ${gate.id} "${nameOf(gate)}" needs passed evidence${gate.check ? ': ' + gate.check : ''}.`
    ),
  ]
}

const weight = { high: 0, normal: 1, low: 2 }

// Tasks that can start now, in the order of the stages and then by priority.
/** @param {Project} p @returns {Entry[]} */
export function readyTasks(p) {
  const tasks = p.list('tasks')
  const parents = new Set(tasks.map((task) => task.parent))
  const stages = new Map(p.list('roadmap').map((stage, place) => [stage.id, place]))
  const place = (task) => stages.get(task.stage) ?? stages.size
  return tasks
    .filter((task) => task.status === 'todo' && !parents.has(task.id) && !waitsFor(p, task).length)
    .sort((a, b) => place(a) - place(b) || weight[a.priority] - weight[b.priority])
}

// Tasks with subtasks only group them, so they do not count themselves.
/** @param {Project} p @param {Entry[]} [tasks] */
export function progressOf(p, tasks = p.list('tasks')) {
  const parents = new Set(p.list('tasks').map((task) => task.parent))
  const counted = tasks.filter((task) => !parents.has(task.id))
  const done = counted.filter((task) => task.status === 'done')
  return {
    total: counted.length,
    done: done.length,
    proven: done.filter((task) => proofOf(p, task) === 'proven').length,
  }
}

// A stage is done when its tasks are done and its gates have passed.
/** @param {Project} p @param {string} stage @returns {'planned' | 'active' | 'gate' | 'done'} */
export function stageState(p, stage) {
  const tasks = p.list('tasks').filter((task) => task.stage === stage)
  const { total, done } = progressOf(p, tasks)
  if (!total || done < total) return tasks.some((task) => task.status !== 'todo') ? 'active' : 'planned'
  return gatesAfter(p, stage).every((gate) => stateOf(p, gate, { stage }) === 'passed') ? 'done' : 'gate'
}

// What somebody should look at, the most urgent first.
/** @param {Project} p @returns {{ section: import('./schema.mjs').Section, id: string, text: string }[]} */
export function problemsOf(p, now = Date.now()) {
  const found = []
  const note = (section, { id }, text) => found.push({ section, id, text })
  for (const issue of p.list('issues'))
    if (issue.status === 'open' && (issue.kind === 'blocker' || issue.severity === 'high'))
      note('issues', issue, issue.kind === 'blocker' ? 'Blocks the work' : 'Open, with high severity')
  for (const task of p.list('tasks')) {
    const holder = p.get('agents', task.agent)
    if (task.status === 'blocked') note('tasks', task, 'Blocked')
    if (task.status === 'doing' && (!holder || presenceOf(holder, now) !== 'active'))
      note(
        'tasks',
        task,
        holder ? nameOf(holder) + ' started it and is not active' : 'In progress without an agent'
      )
    if (task.status === 'done' && proofOf(p, task) === 'failed') note('tasks', task, 'Done, but a check failed')
  }
  for (const stage of p.list('roadmap'))
    if (stageState(p, stage.id) === 'gate') note('roadmap', stage, 'Finished, but its gate has not passed')
  for (const section of /** @type {import('./schema.mjs').Section[]} */ (Object.keys(sections)))
    for (const entry of p.list(section))
      for (const link of links(section, entry))
        if (!p.get(link.section, link.id))
          note(section, entry, `Names ${link.id}, which is not in ${link.section}`)
  return found
}

const QUIET = 30 * 60 * 1000
// An agent that has not written for a while may be busy, or it may be gone.
/** @param {Entry} agent @returns {'active' | 'quiet' | 'left'} */
export const presenceOf = (agent, now = Date.now()) =>
  agent.left_at && time(agent.left_at) >= time(agent.seen_at)
    ? 'left'
    : now - time(agent.seen_at) < QUIET
      ? 'active'
      : 'quiet'
