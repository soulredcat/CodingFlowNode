import { nameOf, OWNER } from './schema.mjs'
import { isIntact } from './seal.mjs'
import { around, treeOf } from './tree.mjs'
/** @typedef {import('./schema.mjs').Project} Project @typedef {import('./schema.mjs').Entry} Entry */

// Whether a part of the map, for example a folder, holds a symbol. Most IDs continue the ID of what holds them.
/** @param {string} part @param {string} id */
export const covers = (part, id) => id === part || (id.startsWith(part) && !/^[\w-]/.test(id.slice(part.length)))

// Rules with these levels say where an agent may work. The strictest one wins. The other levels say how to work.
const strictness = ['never', 'ask', 'must', 'should', 'may']
/** @param {Entry[]} rules */
export const byStrictness = (rules) =>
  rules.toSorted((a, b) => strictness.indexOf(a.level ?? '') - strictness.indexOf(b.level ?? ''))
/** @param {Entry} rule */
export const isBound = (rule) => ['never', 'ask', 'may'].includes(rule.level ?? '')

// Anybody can add a limit, but a permission only counts once the owner has confirmed it.
/** @param {Entry} rule */
export const isGranted = (rule) =>
  rule.level !== 'may' || (rule.by === OWNER && !!rule.seal && isIntact('rules', rule))

const named = (entry) => `${entry.id} "${nameOf(entry)}"`

/** @type {WeakMap<Project, { closed: Entry[], changed: Entry[] }>} */
const known = new WeakMap()
/** @param {Project} p */
function closedAreas(p) {
  let found = known.get(p)
  if (!found) {
    const rules = byStrictness(p.list('rules'))
    const closed = rules.filter((rule) => ['never', 'ask'].includes(rule.level ?? '') && rule.nodes?.length)
    known.set(p, (found = { closed, changed: rules.filter((rule) => !isIntact('rules', rule)) }))
  }
  return found
}

// Why an agent may not work on a task, as far as the symbols that it names tell. A final answer needs no question.
/** @param {Project} p @param {Entry} task @returns {{ text: string, final?: boolean }[]} */
function limitsOn(p, task) {
  const { closed, changed } = closedAreas(p)
  const found = changed.map((rule) => ({
    text: `Rule ${named(rule)} was changed by hand. The owner has to confirm it with cfn-mcp --review first.`,
  }))
  // A subtask that names no symbols works on those of its task.
  const work = around(treeOf(p).tasks, task.id).find(({ nodes }) => nodes?.length) ?? task
  for (const rule of closed) {
    const inside = work.nodes?.filter((id) => rule.nodes?.some((part) => covers(part, id))) ?? []
    if (!inside.length) continue
    const [about, where] = [`Rule ${named(rule)}`, inside.join(', ')]
    if (rule.level === 'never') {
      const text = `${about} closes ${where} to agents. Leave it to the owner, or take it out of the task.`
      found.push({ text, final: true })
      continue
    }
    const asked = p
      .list('proposals')
      .filter((entry) => entry.rule === rule.id && entry.part === 'tasks' && entry.entry === work.id)
    // Only the review writes an answer with a seal, so one that was written by hand does not count.
    if (asked.some((entry) => entry.status === 'accepted' && entry.seal && isIntact('proposals', entry))) continue
    const last = asked.at(-1)
    if (last?.status === 'open')
      found.push({ text: `${about} waits for the answer of the owner to ${named(last)}.` })
    else if (last?.status === 'declined')
      found.push({
        text: `${about} stays closed for it, because the owner declined ${named(last)}${last.answer ? ': ' + last.answer : '.'}`,
        final: true,
      })
    else
      found.push({
        text: `${about} needs the word of the owner for ${where}. Ask with project_save: {"part": "proposals", "fields": {"title": "…", "text": "why", "part": "tasks", "entry": "${work.id}", "rule": "${rule.id}"}}.`,
      })
  }
  return found
}
/** @param {Project} p @param {Entry} task */
export const closedTo = (p, task) => limitsOn(p, task).map(({ text }) => text)
/** @param {Project} p @param {Entry} task */
export const forbidden = (p, task) => limitsOn(p, task).find(({ final }) => final)?.text
