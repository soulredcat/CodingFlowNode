import { nameOf, sections } from './schema.mjs'
import { around, tasksOf, treeOf } from './tree.mjs'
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

// The symbols that an entry is about.
/** @param {string} section @param {Entry} entry @returns {string[]} */
export const symbolsOf = (section, entry) =>
  section === 'nodes'
    ? [entry.id]
    : section === 'architecture'
      ? [entry.from, entry.to].filter((id) => !!id).map(String)
      : (entry.nodes ?? [])

// Everything in a list that belongs to a task, either by name or through the symbols it works on.
/** @param {Entry[]} entries @param {Entry} task */
export const about = (entries, task) =>
  entries.filter((entry) => entry.tasks?.includes(task.id) || touches(entry.nodes, task.nodes))

/** @param {Project} p @param {Entry} task @returns {Entry[]} */
export function gatesOf(p, task) {
  const { phases: outline, phaseOf } = treeOf(p)
  const phases = around(outline, phaseOf.get(task.id)).map((phase) => phase.id)
  return p
    .list('gates')
    .filter(
      (gate) =>
        gate.applies === 'task' &&
        (gate.tasks || gate.phase ? gate.tasks?.includes(task.id) || phases.includes(gate.phase) : true)
    )
}

/** @param {Project} p @param {string} phase @returns {Entry[]} */
export const gatesAfter = (p, phase) =>
  p
    .list('gates')
    .filter(
      (gate) =>
        gate.applies === 'phase' &&
        (gate.phase ? gate.phase === phase : !treeOf(p).phases.places.get(phase)?.depth)
    )

// The newest result decides. Evidence from before a task was claimed belongs to earlier work.
/** @returns {'open' | 'passed' | 'failed'} */
function verdict(evidence, since = 0) {
  let last
  for (const entry of evidence)
    if (entry.result !== 'info' && time(entry.created_at) >= since)
      if (!last || time(entry.created_at) >= time(last.created_at)) last = entry
  return /** @type {'passed' | 'failed' | undefined} */ (last?.result) ?? 'open'
}

/** @param {Project} p @param {Entry} gate @param {{ task?: Entry, phase?: string }} place */
export const stateOf = (p, gate, { task, phase }) =>
  verdict(
    p
      .list('evidence')
      .filter(
        (entry) => entry.gate === gate.id && (task ? entry.tasks?.includes(task.id) : entry.phase === phase)
      ),
    task && time(task.claimed_at)
  )

// How well a finished task is supported: by passed evidence, by a failed one, or by nothing but its status.
/** @param {Project} p @param {Entry} task @returns {'proven' | 'failed' | 'claimed'} */
export function proofOf(p, task) {
  const evidence = treeOf(p).evidence.get(task.id) ?? []
  // Two kinds of checks may disagree, so each one has to end well.
  const checks = Map.groupBy(evidence, (entry) => entry.gate ?? entry.kind)
  const verdicts = [...checks.values()].map((entries) => verdict(entries))
  return verdicts.includes('failed') ? 'failed' : verdicts.includes('passed') ? 'proven' : 'claimed'
}

// The gates between phases that have not passed, in the order of the phases.
/** @param {Project} p */
function closedGates(p) {
  const tree = treeOf(p)
  return (tree.closed ??= tree.phases.order.flatMap((phase, place) =>
    gatesAfter(p, phase.id)
      .filter((gate) => stateOf(p, gate, { phase: phase.id }) !== 'passed')
      .map((gate) => ({ place, phase, gate }))
  ))
}

// The gates that hold back a phase: those after the phases before it, but not after the ones that it is part of.
/** @param {Project} p @param {string} [id] @returns {string[]} */
export function heldBy(p, id) {
  const { phases } = treeOf(p)
  const closed = id ? closedGates(p) : []
  if (!closed.length) return []
  const own = around(phases, id)
  const place = phases.places.get(id ?? '')?.at ?? 0
  return closed
    .filter((gate) => gate.place < place && !own.includes(gate.phase))
    .map(
      ({ gate, phase }) => `Gate ${gate.id} "${nameOf(gate)}" after ${phase.id} "${nameOf(phase)}" has not passed.`
    )
}

// Why nobody should start a task yet.
/** @param {Project} p @param {Entry} task @returns {string[]} */
export function waitsFor(p, task) {
  const reasons = []
  for (const id of task.needs ?? []) {
    const need = p.get('tasks', id)
    if (need?.status !== 'done') reasons.push(`Task ${id}${need ? ' "' + nameOf(need) + '"' : ''} is not done.`)
  }
  return [...reasons, ...heldBy(p, treeOf(p).phaseOf.get(task.id))]
}

/** @param {Project} p @param {Entry} task @returns {Entry[]} */
export const partsOf = (p, task) => treeOf(p).tasks.places.get(task.id)?.children ?? []

// Why a task cannot count as done yet.
/** @param {Project} p @param {Entry} task @returns {string[]} */
export function missingFor(p, task) {
  const steps = (task.steps ?? []).filter((step) => !step.done).map((step) => `Step "${step.text}" is open.`)
  const parts = partsOf(p, task).filter((part) => part.status !== 'done')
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

// Tasks that can start now, in the order of the phases and then by priority. What has a low priority never holds up
// the rest.
/** @param {Project} p @returns {Entry[]} */
export function readyTasks(p) {
  const tasks = p.list('tasks')
  const { phases, phaseOf } = treeOf(p)
  const order = new Map(phases.order.map((phase, place) => [phase.id, place]))
  const place = (task) => order.get(phaseOf.get(task.id) ?? '') ?? order.size
  return tasks
    .filter((task) => task.status === 'todo' && !partsOf(p, task).length && !waitsFor(p, task).length)
    .sort(
      (a, b) =>
        Number(a.priority === 'low') - Number(b.priority === 'low') ||
        place(a) - place(b) ||
        weight[a.priority] - weight[b.priority]
    )
}

// Tasks with subtasks only group them, so they do not count themselves.
/** @param {Project} p @param {Entry[]} [tasks] */
export function progressOf(p, tasks = p.list('tasks')) {
  const counted = tasks.filter((task) => !partsOf(p, task).length)
  const done = counted.filter((task) => task.status === 'done')
  return {
    total: counted.length,
    done: done.length,
    proven: done.filter((task) => proofOf(p, task) === 'proven').length,
  }
}

// A phase is done when its tasks and the phases inside it are done and its gates have passed.
/** @param {Project} p @param {string} phase @returns {'planned' | 'active' | 'gate' | 'done'} */
export function phaseState(p, phase) {
  const { phases, tasksIn, states } = treeOf(p)
  // What is inside comes later in the order, so its state is known first, however deep it is.
  if (!states.size)
    for (const { id } of phases.order.toReversed()) {
      const own = tasksIn.get(id) ?? []
      const parts = (phases.places.get(id)?.children ?? []).map((part) => states.get(part.id))
      const { total, done } = progressOf(p, own)
      const finished = done === total && total + parts.length > 0 && parts.every((state) => state === 'done')
      const started = own.some((task) => task.status !== 'todo') || parts.some((state) => state !== 'planned')
      const passed = () => gatesAfter(p, id).every((gate) => stateOf(p, gate, { phase: id }) === 'passed')
      states.set(id, finished ? (passed() ? 'done' : 'gate') : started ? 'active' : 'planned')
    }
  return states.get(phase) ?? 'planned'
}

// How far a phase is, together with everything inside it.
/** @param {Project} p @param {string} phase */
export const phaseProgress = (p, phase) => progressOf(p, tasksOf(p, phase))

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
    if (task.status === 'blocked')
      note(
        'tasks',
        task,
        task.reason ? 'Blocked: ' + task.reason.split('\n')[0] : 'Blocked, but nobody wrote down why'
      )
    if (task.status === 'doing' && (!holder || presenceOf(holder, now) !== 'active'))
      note(
        'tasks',
        task,
        holder ? nameOf(holder) + ' started it and is not active' : 'In progress without an agent'
      )
    if (task.status !== 'todo' && proofOf(p, task) === 'failed')
      note('tasks', task, task.status === 'done' ? 'Done, but a check failed' : 'Its last check failed')
  }
  for (const entry of p.list('discussions'))
    if (entry.status === 'open') note('discussions', entry, 'Discussed, but not settled')
  for (const phase of p.list('roadmap')) {
    const failed = gatesAfter(p, phase.id).filter((gate) => stateOf(p, gate, { phase: phase.id }) === 'failed')
    if (failed.length) note('roadmap', phase, 'Its last check failed: ' + failed.map(nameOf).join(', '))
    else if (phaseState(p, phase.id) === 'gate') note('roadmap', phase, 'Finished, but its gate has not passed')
  }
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
