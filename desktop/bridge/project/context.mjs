import { byStrictness, isBound, isGranted } from './bounds.mjs'
import { charter, helper } from './charter.mjs'
import { nameOf, sections } from './schema.mjs'
import { around, goalOf, treeOf } from './tree.mjs'
import { currentPhase, gapsOf, nextStep } from './direction.mjs'
import { proofFor, stateOf, trustOf } from './proof.mjs'
import { reasonsFor } from './reasons.mjs'
import * as rules from './rules.mjs'
import { inShort, lessonsFor } from '../ratings/lessons.mjs'

// An answer has to leave an agent room to think.
const ROOM = 24000
const sizeOf = (value) => Buffer.byteLength(JSON.stringify(value) ?? '')

// Dates and authors matter to people more than to the next step of an agent.
export const short = ({ created_at, updated_at, by, claimed_at, pid, revision, seal, crossings, ...entry }) =>
  entry
const brief = (entry) => ({ id: entry.id, title: nameOf(entry) })

// A discussion can grow long. The latest messages matter most.
const talk = ({ messages = [], ...entry }) => ({
  ...short(entry),
  ...(messages.length > 4 && { earlier_messages: messages.length - 4 }),
  messages: messages.slice(-4).map(({ by, kind, text }) => ({ by, kind, text })),
})

// Fill an answer with the most important parts first, and say how much was left out.
function fit(answer, parts, most = {}) {
  let room = ROOM - sizeOf(answer)
  const omitted = {}
  for (const [name, entries] of Object.entries(parts)) {
    if (!entries.length) continue
    const kept = []
    for (const entry of entries.slice(0, most[name])) {
      if ((room -= sizeOf(entry) + 1) < 0) break
      kept.push(entry)
    }
    if (kept.length) answer[name] = kept
    if (kept.length < entries.length) omitted[name] = entries.length - kept.length
  }
  return Object.keys(omitted).length ? { ...answer, omitted } : answer
}

const newest = (entries) => entries.toReversed()
// A permission that the owner has not confirmed is none yet.
const rule = (entry) => ({ ...short(entry), ...(!isGranted(entry) && { waits_for_owner: true }) })

const NEWS = ['sessions', 'agents', 'evidence', 'references', 'commits']
// What an agent needs to know before it picks its work.
export function briefing(p, me, attention = rules.problemsOf(p)) {
  const tasks = p.list('tasks')
  const notes = newest(p.list('notes'))
  const holder = (task) => {
    const agent = p.get('agents', task.agent)
    return { agent: task.agent, ...(agent && { presence: rules.presenceOf(agent) }) }
  }
  const answer = {
    project: p.name,
    ...(p.summary && { summary: p.summary }),
    you: me.id,
    next: nextStep(p, me.id),
    // These hold in every project, and nothing in this file changes them.
    fixed_rules: {
      absolute: charter.absolute,
      you_may: charter.may,
      ask_the_owner_first: charter.ask,
      never: charter.never,
    },
    entries: Object.fromEntries(
      Object.keys(sections)
        .map((section) => [section, p.list(section).length])
        .filter(([, count]) => count)
    ),
  }
  const open = (section) => p.list(section).filter((entry) => entry.status === 'open')
  // The outermost phases, and the ones next to the current work.
  const { phases } = treeOf(p)
  const path = around(phases, currentPhase(p)?.id).map((phase) => phase.id)
  const near = phases.order.filter(({ id, parent }) => !phases.places.get(id)?.depth || path.includes(parent))
  const parts = {
    yours: tasks
      .filter((task) => task.agent === me.id && task.status !== 'done')
      .map((task) => ({
        ...short(task),
        open_because: reasonsFor(p, 'tasks', task),
        notes: notes
          .filter((note) => note.tasks?.includes(task.id))
          .slice(0, 5)
          .map(short),
      })),
    goals: open('goals').map(short),
    limits: p.list('limits').map(short),
    rules: byStrictness(p.list('rules'))
      .filter((entry) => isBound(entry) || (entry.level === 'must' && !entry.nodes))
      .map(rule),
    requests: open('requests').map(short),
    discussions: newest(open('discussions')).map(talk),
    // The owner has to decide about these. Nobody needs to propose them again.
    proposals: open('proposals').map(short),
    phases: near.map((phase) => ({
      ...brief(phase),
      ...(phase.parent && { parent: phase.parent }),
      state: rules.phaseState(p, phase.id),
      ...rules.phaseProgress(p, phase.id),
      ...(phases.places.get(phase.id).below && { sub_phases: phases.places.get(phase.id).below }),
      ...(rules.phaseState(p, phase.id) === 'active' && {
        open_because: reasonsFor(p, 'roadmap', phase).slice(0, 3),
      }),
    })),
    attention: attention.slice(0, 20),
    ratings: inShort(p),
    working: tasks.filter((task) => task.status === 'doing').map((task) => ({ ...brief(task), ...holder(task) })),
    ready: rules
      .readyTasks(p)
      .slice(0, 10)
      .map((task) => ({ ...brief(task), phase: task.phase, priority: task.priority })),
    // Changes by others since this agent was last here.
    news: Object.keys(sections)
      .filter((section) => !NEWS.includes(section))
      .flatMap((section) => p.list(section).map((entry) => ({ section, entry })))
      .filter(({ entry }) => me.since && entry.updated_at > me.since && entry.by !== me.id)
      .sort((a, b) => (a.entry.updated_at < b.entry.updated_at ? 1 : -1))
      .slice(0, 15)
      .map(({ section, entry }) => ({ part: section, ...brief(entry), by: entry.by })),
    last_sessions: handovers(p)
      .slice(0, 3)
      .map(({ stopped, answers, size, ...session }) => short(session)),
    gaps: gapsOf(p).slice(0, 10),
    info: p.list('info').map(short),
  }
  // Only the weakest ratings. The tool rate lists them all.
  const told = fit(answer, parts, { ratings: 5 })
  remember(p, told, me.given)
  return told
}

// What earlier sessions left. One that broke off says nothing itself, but its open tasks do.
function handovers(p) {
  const open = (id) => !['done', undefined].includes(p.get('tasks', id)?.status)
  const gone = ({ ended_at, agent }) =>
    ended_at || rules.presenceOf(p.get('agents', agent) ?? { id: '' }) !== 'active'
  return newest(p.list('sessions')).flatMap((session) => {
    if (session.text) return session
    const tasks = session.tasks?.filter(open) ?? []
    if (!tasks.length || !gone(session)) return []
    return { ...session, tasks, text: 'It broke off without a summary. These tasks are still open.' }
  })
}

// General entries are the same for every task. An agent gets them once, and later only their number.
const general = {
  info: 'info',
  limits: 'limits',
  goals: 'goals',
  general_memory: 'memory',
  general_decisions: 'decisions',
}
const keyOf = (p, name, { id }) => `${general[name]} ${id} ${p.get(general[name], id)?.revision ?? 0}`
function remember(p, answer, given) {
  for (const name of Object.keys(general))
    for (const entry of answer[name] ?? []) given?.add(keyOf(p, name, entry))
}

// Everything recorded that concerns a task or some symbols, and nothing else.
export function context(p, { task, nodes = [] }, map = {}, command = 'cfn-mcp', given = undefined) {
  const item = task ?? { id: '' }
  const place = { ...item, nodes: [...(item.nodes ?? []), ...nodes] }
  const about = (section) => rules.about(p.list(section), place)
  const touches = (part) => place.nodes.some((id) => rules.covers(part, id) || rules.covers(id, part))
  const everywhere = (section) => p.list(section).filter((entry) => !entry.nodes && !entry.tasks)
  const chain = (section, id) => {
    const found = []
    for (let entry = p.get(section, id); entry && !found.includes(entry); entry = p.get(section, entry.parent))
      found.push(entry)
    return found
  }
  const [phase, ...outer] = around(treeOf(p).phases, treeOf(p).phaseOf.get(item.id))
  const answer = {
    // Agents lose what they read at the start of a long session, so this comes with every task.
    absolute: helper,
    ...(task && { task: short(task) }),
    ...(phase && { phase: short(phase) }),
    ...(Object.keys(map).length && { map }),
  }
  const others = p.list('tasks').filter((other) => other.id !== item.id && other.status === 'doing')
  const parts = {
    open_because: task ? reasonsFor(p, 'tasks', task) : [],
    missing: task && task.status === 'todo' ? rules.missingFor(p, task) : [],
    discussions: newest(
      p
        .list('discussions')
        .filter((entry) => about('discussions').includes(entry) || (phase && entry.phase === phase.id))
    )
      .sort((a, b) => Number(a.status === 'settled') - Number(b.status === 'settled'))
      .map((entry) => (entry.status === 'open' ? talk(entry) : { ...brief(entry), outcome: entry.outcome })),
    // Somebody else may be changing the same code right now.
    also_working_here: others
      .filter((other) => other.nodes?.some(touches))
      .map((other) => ({ ...brief(other), agent: other.agent })),
    rules: byStrictness([...about('rules'), ...everywhere('rules')]).map(rule),
    boundaries: p
      .list('architecture')
      .filter(({ from, to }) => (!from && !to) || [from, to].some((part) => part && touches(part)))
      .map(short),
    // What failed before comes first, so that nobody tries it again.
    notes: newest(about('notes'))
      .sort((a, b) => Number(b.kind === 'tried') - Number(a.kind === 'tried'))
      .map(short),
    nodes: p
      .list('nodes')
      .filter((node) => touches(node.id))
      .map(short),
    gates: task
      ? rules.gatesOf(p, task).map((gate) => ({
          ...short(gate),
          proof: proofFor(gate),
          state: stateOf(p, gate, { task }),
          ...(proofFor(gate) === 'run' && { run: `${command} --check ${gate.id} --task ${task.id}` }),
        }))
      : [],
    // What the best similar repositories do better here, with the places to learn from.
    ratings: lessonsFor(p, place),
    outer_phases: outer.map(brief),
    goals: chain('goals', goalOf(p, phase?.id)).map(short),
    limits: p.list('limits').map(brief),
    requests: p
      .list('requests')
      .filter((request) => task && request.tasks?.includes(task.id))
      .map(short),
    parents: chain('tasks', item.parent).map(brief),
    needs: (item.needs ?? [])
      .flatMap((id) => p.get('tasks', id) ?? [])
      .map((need) => ({ ...brief(need), status: need.status })),
    issues: about('issues')
      .filter((issue) => issue.status === 'open')
      .map(short),
    decisions: about('decisions')
      .filter((decision) => decision.status !== 'replaced')
      .map(short),
    memory: newest(about('memory')).map(short),
    evidence: newest(p.list('evidence').filter((entry) => task && entry.tasks?.includes(task.id)))
      .slice(0, 10)
      .map((entry) => ({ ...short(entry), source: trustOf(p, entry, { task }) })),
    sessions: newest(
      p.list('sessions').filter((session) => session.text && task && session.tasks?.includes(task.id))
    )
      .slice(0, 3)
      .map(short),
    info: p.list('info').map(short),
    general_memory: newest(everywhere('memory')).map(short),
    // Titles are enough to know which of them to look up with project_list.
    general_decisions: newest(everywhere('decisions').filter((decision) => decision.status === 'accepted')).map(
      brief
    ),
  }
  const again = {}
  if (given)
    for (const name of Object.keys(general)) {
      const fresh = parts[name].filter((entry) => !given.has(keyOf(p, name, entry)))
      if (fresh.length < parts[name].length) again[name] = parts[name].length - fresh.length
      parts[name] = fresh
    }
  if (Object.keys(again).length) answer.already_given = again
  const told = fit(answer, parts, { general_memory: 20, general_decisions: 30 })
  remember(p, told, given)
  return told
}

// Entries that match, in pages.
export function page(entries, after) {
  const key = ({ part, id }) => (part ? part + ' ' : '') + id
  const start = after ? entries.findIndex((entry) => key(entry) === after) + 1 : 0
  if (after && !start) throw Error('Unknown page. Start again without after.')
  const rest = entries.slice(start).map(short)
  const found = []
  let room = ROOM
  for (const entry of rest) {
    if ((room -= sizeOf(entry) + 1) < 0 && found.length) break
    found.push(entry)
  }
  return { total: entries.length, entries: found, ...(found.length < rest.length && { more: key(found.at(-1)) }) }
}
