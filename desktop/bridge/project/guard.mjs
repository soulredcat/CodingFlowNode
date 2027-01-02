import { unmetBy } from './direction.mjs'
import { isSolved, stateOf } from './proof.mjs'
import { doubtsOf, gatesAfter, gatesOf, holding, missingFor, waitsFor } from './rules.mjs'
import { Refusal } from './refusal.mjs'
import { check, nameOf, sections } from './schema.mjs'
import { around, treeOf } from './tree.mjs'
import { kept } from '../ratings/format.mjs'
/** @typedef {import('./schema.mjs').Project} Project @typedef {import('./schema.mjs').Entry} Entry */

// Fields that say who wrote something and when. Only the tools know that.
export const filled = ['created_at', 'updated_at', 'done_at', 'by', 'revision', 'seal', 'source', 'crossings']
// Agents add to these parts, because that never loosens anything. The rest is up to the owner.
export const owned = ['rules', 'gates', 'limits', 'architecture']

/** @param {object} fields */
export function plain(fields) {
  const own = filled.filter((key) => key in fields)
  if (own.length) throw Error(`The tools fill in ${own.join(', ')}.`)
  return fields
}

const refer = (part, id) =>
  `Save a proposal instead and go on with other work: {"part": "proposals", "fields": {"title": "…", "text": "why", "part": "${part}", "entry": "${id}", "change": {…}}}. The owner decides about it with cfn-mcp --review.`

const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)

// Whether a change needs the word of the owner.
/** @param {string} part @param {Entry} entry @param {Record<string, any>} fields */
function isOwned(part, entry, fields) {
  const changed = Object.keys(fields).filter((key) => fields[key] !== undefined && !same(entry[key], fields[key]))
  if (owned.includes(part)) return changed.length > 0
  if (part === 'requests')
    return changed.some((key) => ['title', 'text'].includes(key) && entry[key]) || fields.status === 'dropped'
  if (part === 'goals' && changed.includes('criteria'))
    return !!entry.criteria?.some(({ text }) => !fields.criteria?.some((step) => step.text === text))
  return false
}

// A change that agents propose has to be one that the owner can accept as it is.
/** @param {Project} project @param {Record<string, any>} fields */
function guardProposal(project, { part, entry, change, before, removes, rule, text, status, answer }) {
  if (status || answer) throw Error('Only the owner decides about a proposal.')
  if (!text) throw Error('Say in text why the owner should accept it.')
  if (['agents', 'sessions', 'proposals', 'evidence', ...kept].includes(part ?? ''))
    throw Error(`Nobody changes ${part} with a proposal.`)
  if (!Object.hasOwn(sections, part ?? '') || !project.get(part, entry))
    throw Error(`part and entry have to name what should change, but ${part} has no "${entry}".`)
  if (rule) {
    if (part !== 'tasks' || change || before || removes)
      throw Error('With rule, a proposal asks for one task: part is tasks, and entry its id.')
    if (project.get('rules', rule)?.level !== 'ask')
      throw Error(`rule has to name a rule of the level ask, but "${rule}" is none.`)
    return
  }
  if (!change && !before && !removes) throw Error('Pass change with the new fields, before, removes, or rule.')
  if (before && !project.get(part, before)) throw Error(`before: ${part} has no "${before}".`)
  const known = Object.entries(plain(change ?? {})).filter(([, value]) => value !== null)
  check(part, { id: entry, ...Object.fromEntries(known) }, true)
  if (part === 'tasks' && ['status', 'agent', 'claimed_at'].some((key) => key in (change ?? {})))
    throw Error('Change a status with the tools for it.')
}

// What agents may write, and where they have to use another tool.
/** @param {Project} project @param {{ part: any, id?: string, fields: Record<string, any> }} item */
export function guard(project, { part, id, fields }) {
  if (!part || !fields) throw Error('Every entry needs a part and fields.')
  plain(fields)
  if (['agents', 'sessions'].includes(part))
    throw Error(`The tools fill in ${part}. Use project_start and project_end.`)
  if (part === 'commits') throw Error('The tools read the commits from Git. Nobody writes them down.')
  if (kept.includes(part))
    throw Error(
      'Use rate to compare with the best repositories, and rate_review to check what somebody else compared.'
    )
  if (part === 'nodes' && !id) throw Error('Use the ID of the symbol in the code map as id.')
  if (part === 'discussions' && ('messages' in fields || 'outcome' in fields || 'status' in fields))
    throw Error('Use discuss to answer or to settle a discussion.')
  const entry = Object.hasOwn(sections, part) ? project.get(part, id) : undefined
  if (part === 'evidence' && entry)
    throw Error('Evidence stays as it was written. Add a newer one, because the newest result decides.')
  if (part === 'proposals') {
    if (entry) throw Error('A proposal stays as it is. Remove it and save another one.')
    guardProposal(project, fields)
  }
  if (entry && isOwned(part, entry, fields))
    throw new Refusal('owner', `Only the owner changes this. ${refer(part, entry.id)}`)
  if (part !== 'tasks') return
  if ('claimed_at' in fields || 'agent' in fields) throw Error('Use task_claim to take a task.')
  if (entry && 'status' in fields) throw Error('Use task_report to change the status.')
  if (['doing', 'review'].includes(fields.status)) throw Error('Add the task first, then use task_claim.')
  if (fields.status === 'blocked' && !fields.reason) throw Error('Say in reason what blocks it.')
}

/** @param {Project} project @param {any} part @param {string} id @param {string} me */
export function guardRemoval(project, part, id, me) {
  const entry = Object.hasOwn(sections, part) ? project.get(part, id) : undefined
  if (!entry) return
  if (part === 'commits') throw Error('Commits stay, also those that nobody rated.')
  if (part === 'evidence') throw Error('Evidence stays. Add a newer one, because the newest result decides.')
  if (part === 'proposals' && (entry.status !== 'open' || entry.by !== me))
    throw Error('Only its author takes back a proposal, and only before the owner has decided.')
  if ([...owned, 'goals', 'requests'].includes(part))
    throw new Refusal(
      'owner',
      `Only the owner removes this. ${refer(part, entry.id).replace('"change": {…}', '"removes": true')}`
    )
}

// Moving work must not take it out of a gate that has not passed. Otherwise a new order would be enough to pass by.
/** @param {Project} before @param {Project} after */
export function guardGates(before, after) {
  /** @param {string} part @param {Entry} entry @param {Entry} gate */
  const refuse = (part, entry, gate) => {
    throw new Refusal(
      'early',
      `This would take ${entry.id} "${nameOf(entry)}" out of gate ${gate.id} "${nameOf(gate)}", which has not passed. Only the owner does that. ${refer(part, entry.id)}`
    )
  }
  for (const task of before.list('tasks')) {
    const now = after.get('tasks', task.id)
    if (!now || task.status === 'done') continue
    const gates = gatesOf(after, now)
    for (const gate of gatesOf(before, task))
      if (!gates.some(({ id }) => id === gate.id) && stateOf(before, gate, { task }) !== 'passed')
        refuse('tasks', task, gate)
    const held = holding(before, treeOf(before).phaseOf.get(task.id))
    if (!held.length) continue
    const still = holding(after, treeOf(after).phaseOf.get(task.id))
    for (const { gate, phase } of held)
      if (
        !still.some((other) => other.gate.id === gate.id && other.phase.id === phase.id) &&
        stateOf(after, gate, { phase: phase.id }) !== 'passed'
      )
        refuse('tasks', task, gate)
  }
  for (const phase of before.list('roadmap')) {
    if (!after.get('roadmap', phase.id)) continue
    const gates = gatesAfter(after, phase.id)
    for (const gate of gatesAfter(before, phase.id))
      if (!gates.some(({ id }) => id === gate.id) && stateOf(before, gate, { phase: phase.id }) !== 'passed')
        refuse('roadmap', phase, gate)
  }
}

// Nothing counts as finished just because somebody says so.
/** @type {Record<string, (project: Project, entry: Entry) => string[]>} */
const missing = {
  tasks: (project, task) =>
    task.status === 'done' ? [...new Set([...waitsFor(project, task), ...missingFor(project, task)])] : [],
  goals: (project, goal) => (goal.status === 'done' ? unmetBy(project, goal) : []),
  requests: (project, request) =>
    request.status !== 'done'
      ? []
      : (request.tasks ?? [])
          .map((id) => project.get('tasks', id))
          .filter((task) => !!task && task.status !== 'done')
          .map((task) => `Task ${task?.id} "${nameOf(/** @type {Entry} */ (task))}" is not done.`),
  issues(project, issue) {
    if (issue.status === 'open') return []
    if (!issue.fix)
      return [
        issue.status === 'fixed'
          ? 'Say in fix what solved it, so that nobody has to search again.'
          : 'Say in fix why nothing has to be fixed.',
      ]
    if (issue.status === 'closed' || isSolved(project, issue)) return []
    return ['It needs passed evidence that names it in issues, or a finished task that has some.']
  },
}
/** @param {Project} project @param {any} part @param {string} id */
export function finish(project, part, id) {
  const entry = project.get(part, id)
  const reasons = (entry && missing[part]?.(project, entry)) || []
  if (reasons.length) throw new Refusal('proof', `${part} "${id}" is not finished yet. ${reasons.join(' ')}`)
}

// A finished task cannot get open steps, needs or subtasks without being reopened.
/** @param {Project} before @param {Project} after @param {string} id */
export function stayFinished(before, after, id) {
  for (const task of around(treeOf(after).tasks, id)) {
    const last = before.get('tasks', task.id)
    if (task.status !== 'done' || last?.status !== 'done' || doubtsOf(before, last).length) continue
    const [flaw] = doubtsOf(after, task)
    if (flaw)
      throw Error(
        `Task ${task.id} "${nameOf(task)}" is done, and this would change that: ${flaw} Reopen it first with task_claim and take_over.`
      )
  }
}
