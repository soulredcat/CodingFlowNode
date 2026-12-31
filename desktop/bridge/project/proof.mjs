import { isIntact } from './seal.mjs'
import { tasksOf, treeOf } from './tree.mjs'
/** @typedef {import('./schema.mjs').Project} Project @typedef {import('./schema.mjs').Entry} Entry */
/** @typedef {{ task?: Entry, phase?: string }} Place */
/** @typedef {'unknown' | 'reported' | 'other' | 'run' | 'owner'} Trust */

export const time = (value) => (value ? Date.parse(value) : 0)

// How far a result can be trusted, from the weakest source to the strongest: nobody knows where it comes from, the
// agent says it about its own work, another agent says it, the tool ran the command itself, or the owner says it.
/** @type {Trust[]} */
export const trusts = ['unknown', 'reported', 'other', 'run', 'owner']

// The source of a result. It follows from who wrote it down and how, so an agent cannot choose it.
/** @param {Project} p @param {Entry} entry @param {Place} [place] @returns {Trust} */
export function trustOf(p, entry, { task, phase } = {}) {
  if (!entry.seal || !isIntact('evidence', entry)) return 'unknown'
  if (entry.source && entry.source !== 'reported') return /** @type {Trust} */ (entry.source)
  if (!entry.by) return 'unknown'
  const named = (entry.tasks ?? []).map((id) => p.get('tasks', id))
  const work = task ? [task] : phase || !named.length ? tasksOf(p, phase ?? entry.phase ?? '') : named
  const workers = new Set(work.map((task) => task?.agent).filter(Boolean))
  return workers.size && !workers.has(entry.by) ? 'other' : 'reported'
}

// The source that a gate asks for. A command has to be run, and anything else needs somebody who did not do the work.
/** @param {Entry} gate @returns {Trust} */
export const proofFor = (gate) =>
  /** @type {Trust} */ (gate.proof === 'auto' ? (gate.check ? 'run' : 'other') : gate.proof)

const asks = {
  reported: () => 'passed evidence',
  other: () => 'passed evidence from another agent or the owner',
  run: (gate) => `the result of its command, run by cfn-mcp with --check ${gate.id}`,
  owner: () => 'the word of the owner, given with cfn-mcp --review',
}
// What a gate still needs, in words that tell how to get it.
/** @param {Entry} gate */
export const wants = (gate) => asks[proofFor(gate)](gate) + (gate.check ? ': ' + gate.check : '')

// The newest result decides. Evidence from before a task was claimed belongs to earlier work.
/** @param {Entry[]} evidence @returns {'open' | 'passed' | 'failed'} */
function verdict(evidence, since = 0) {
  let last
  for (const entry of evidence)
    if (entry.result !== 'info' && time(entry.created_at) >= since)
      if (!last || time(entry.created_at) >= time(last.created_at)) last = entry
  return /** @type {'passed' | 'failed' | undefined} */ (last?.result) ?? 'open'
}

// Anybody can say that something failed. That it passed needs a source that is good enough.
const counts = (p, place, least) => (entry) =>
  entry.result !== 'passed' || trusts.indexOf(trustOf(p, entry, place)) >= trusts.indexOf(least)

/** @param {Project} p @param {Entry} gate @param {Place} place */
export function stateOf(p, gate, place) {
  const { evidence, results } = treeOf(p)
  const found = (place.task ? evidence.get(place.task.id) : results.get(place.phase ?? '')) ?? []
  const own = found.filter((entry) => entry.gate === gate.id)
  return verdict(own.filter(counts(p, place, proofFor(gate))), place.task && time(place.task.claimed_at))
}

// How well a task is supported: by passed evidence, by a failed one, or by nothing but its status.
/** @param {Project} p @param {Entry} task @returns {'proven' | 'failed' | 'claimed'} */
export function proofOf(p, task, since = 0) {
  const evidence = (treeOf(p).evidence.get(task.id) ?? []).filter(counts(p, { task }, 'reported'))
  // Two kinds of checks may disagree, so each one has to end well.
  const checks = Map.groupBy(evidence, (entry) => entry.gate ?? entry.kind)
  const verdicts = [...checks.values()].map((entries) => verdict(entries, since))
  return verdicts.includes('failed') ? 'failed' : verdicts.includes('passed') ? 'proven' : 'claimed'
}

// Whether something shows that an issue is solved: evidence about itself, or a finished task that has some.
/** @param {Project} p @param {Entry} issue */
export function isSolved(p, issue) {
  const about = p.list('evidence').filter((entry) => entry.issues?.includes(issue.id))
  if (verdict(about.filter(counts(p, {}, 'reported')), time(issue.created_at)) === 'passed') return true
  const tasks = (issue.tasks ?? []).map((id) => p.get('tasks', id))
  return tasks.some((task) => task?.status === 'done' && proofOf(p, task) === 'proven')
}
