import { stateOf, wants } from './proof.mjs'
import { gatesAfter, heldBy, missingFor, partsOf, phaseState, unproven, waitsFor } from './rules.mjs'
import { nameOf } from './schema.mjs'
import { tasksOf, treeOf } from './tree.mjs'
/** @typedef {import('./schema.mjs').Project} Project @typedef {import('./schema.mjs').Entry} Entry */

const named = (entry) => `${entry.id} "${nameOf(entry)}"`
const count = (number, word) => `${number} ${word}${number === 1 ? '' : 's'}`

// Who wrote last. Until somebody else does, there is nothing to answer.
/** @param {Entry} discussion */
export const lastWord = (discussion) => discussion.messages?.at(-1)?.by ?? discussion.by

// Open issues and discussions about an entry.
/** @param {Project} p @param {'tasks' | 'issues' | 'phase'} key @param {string} id */
export function openAbout(p, key, id) {
  const open = (section) =>
    p
      .list(section)
      .filter(
        (entry) => entry.status === 'open' && (key === 'phase' ? entry.phase === id : entry[key]?.includes(id))
      )
  return { issues: key === 'tasks' ? open('issues') : [], discussions: open('discussions') }
}

/** @param {Project} p @param {Entry} task */
function taskReasons(p, task) {
  const { issues, discussions } = openAbout(p, 'tasks', task.id)
  const parts = partsOf(p, task).filter((part) => part.status !== 'done')
  const found = [
    ...(task.reason ? [task.reason] : []),
    ...issues.map((issue) => `${issue.kind === 'blocker' ? 'Blocker' : 'Issue'} ${named(issue)} is open.`),
    ...discussions.map((entry) => `Discussion ${named(entry)} is not settled.`),
  ]
  if (task.status === 'blocked' && !found.length) found.push('It is blocked, but nobody wrote down why.')
  for (const part of parts.filter((part) => part.status === 'blocked').slice(0, 3))
    found.push(`Subtask ${named(part)} is blocked${part.reason ? ': ' + part.reason : '.'}`)
  // A few open subtasks are named, and many are counted.
  const many = parts.length > 3 || (task.status === 'todo' && parts.length > 0)
  if (many)
    found.push(
      `${parts.length} of ${count(partsOf(p, task).length, 'subtask')} ${parts.length === 1 ? 'is' : 'are'} open.`
    )
  if (task.status === 'todo') found.push(...waitsFor(p, task))
  // Before the work begins, everything is missing. While it is blocked, there is nothing to show yet.
  else
    found.push(
      ...missingFor(p, task)
        .filter((text) => !many || !text.startsWith('Subtask '))
        .filter((text) => text !== unproven || task.status !== 'blocked')
    )
  if (task.status === 'doing' && !found.length) found.push('Everything is there, but nobody reported it as done.')
  if (task.status === 'review') found.push('It waits for a review.')
  return found.length ? found : ['Nobody has started it.']
}

/** @param {Project} p @param {Entry} phase */
function phaseReasons(p, phase) {
  const { discussions } = openAbout(p, 'phase', phase.id)
  const parts = treeOf(p).phases.places.get(phase.id)?.children ?? []
  const left = parts.filter((part) => phaseState(p, part.id) !== 'done')
  const all = tasksOf(p, phase.id).filter((task) => !partsOf(p, task).length)
  const open = all.filter((task) => task.status !== 'done')
  // A task with subtasks can be blocked as a whole.
  const blocked = tasksOf(p, phase.id).filter((task) => task.status === 'blocked')
  const started = open.filter((task) => task.status === 'doing' || task.status === 'review')
  const found = [
    ...(phase.reason ? [phase.reason] : []),
    ...discussions.map((entry) => `Discussion ${named(entry)} is not settled.`),
    ...blocked.slice(0, 3).map((task) => `Task ${named(task)} is blocked: ${taskReasons(p, task)[0]}`),
    ...heldBy(p, phase.id),
  ]
  if (blocked.length > 3) found.push(`${blocked.length - 3} more tasks are blocked.`)
  if (left.length)
    found.push(`${left.length} of ${count(parts.length, 'sub-phase')} ${left.length === 1 ? 'is' : 'are'} open.`)
  if (open.length)
    found.push(
      `${open.length} of ${count(all.length, 'task')} ${open.length === 1 ? 'is' : 'are'} open${started.length ? `, ${started.length} of them in progress` : ''}.`
    )
  if (!all.length && !parts.length) found.push('It has no tasks yet.')
  if (phaseState(p, phase.id) === 'gate')
    for (const gate of gatesAfter(p, phase.id))
      if (stateOf(p, gate, { phase: phase.id }) !== 'passed')
        found.push(`Gate ${named(gate)} needs ${wants(gate)}.`)
  return found
}

// Why a phase or a task is not finished yet, the most important reason first.
/** @param {Project} p @param {'roadmap' | 'tasks'} section @param {Entry} entry @returns {string[]} */
export function reasonsFor(p, section, entry) {
  if (section === 'roadmap') return phaseState(p, entry.id) === 'done' ? [] : phaseReasons(p, entry)
  return entry.status === 'done' ? [] : taskReasons(p, entry)
}
