import { nameOf, sections } from './schema.mjs'
import * as rules from './rules.mjs'

// An answer has to leave an agent room to think.
const ROOM = 24000
const sizeOf = (value) => Buffer.byteLength(JSON.stringify(value) ?? '')

// Dates and authors matter to people more than to the next step of an agent.
export const short = ({ created_at, updated_at, by, claimed_at, pid, ...entry }) => entry
const brief = (entry) => ({ id: entry.id, title: nameOf(entry) })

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

// What an agent needs to know before it picks its work.
export function briefing(p, me) {
  const tasks = p.list('tasks')
  const holder = (task) => {
    const agent = p.get('agents', task.agent)
    return { agent: task.agent, ...(agent && { presence: rules.presenceOf(agent) }) }
  }
  const answer = {
    project: p.name,
    ...(p.summary && { summary: p.summary }),
    you: me.id,
    next: 'Claim a task with task_claim, read project_context, report with task_report, and finish with project_end.',
    entries: Object.fromEntries(
      Object.keys(sections)
        .map((section) => [section, p.list(section).length])
        .filter(([, count]) => count)
    ),
  }
  return fit(answer, {
    yours: tasks.filter((task) => task.agent === me.id && task.status !== 'done').map(short),
    goals: p
      .list('goals')
      .filter((goal) => goal.status === 'open')
      .map(short),
    rules: p
      .list('rules')
      .filter((rule) => rule.level === 'must' && !rule.nodes)
      .map(short),
    stages: p.list('roadmap').map((stage) => ({
      ...brief(stage),
      state: rules.stageState(p, stage.id),
      ...rules.progressOf(
        p,
        tasks.filter((task) => task.stage === stage.id)
      ),
    })),
    attention: rules.problemsOf(p).slice(0, 20),
    working: tasks.filter((task) => task.status === 'doing').map((task) => ({ ...brief(task), ...holder(task) })),
    ready: rules
      .readyTasks(p)
      .slice(0, 10)
      .map((task) => ({ ...brief(task), stage: task.stage, priority: task.priority })),
    info: p.list('info').map(short),
    last_sessions: newest(p.list('sessions').filter((session) => session.text))
      .slice(0, 5)
      .map(short),
  })
}

// Everything recorded that concerns a task or some symbols, and nothing else.
export function context(p, { task, nodes = [] }, map = {}) {
  const item = task ?? { id: '' }
  const place = { ...item, nodes: [...(item.nodes ?? []), ...nodes] }
  const about = (section) => rules.about(p.list(section), place)
  const touches = (part) => place.nodes.some((id) => rules.covers(part, id) || rules.covers(id, part))
  const general = (section) => p.list(section).filter((entry) => !entry.nodes && !entry.tasks)
  const chain = (section, id) => {
    const found = []
    for (let entry = p.get(section, id); entry && !found.includes(entry); entry = p.get(section, entry.parent))
      found.push(entry)
    return found
  }
  const stage = p.get('roadmap', item.stage)
  const answer = {
    ...(task && { task: short(task) }),
    ...(stage && { stage: short(stage) }),
    ...(Object.keys(map).length && { map }),
  }
  const must = (rule) => (rule.level === 'must' ? 0 : 1)
  const others = p.list('tasks').filter((other) => other.id !== item.id && other.status === 'doing')
  const parts = {
    waits_for: task ? rules.waitsFor(p, task) : [],
    missing: task ? rules.missingFor(p, task) : [],
    // Somebody else may be changing the same code right now.
    also_working_here: others
      .filter((other) => other.nodes?.some(touches))
      .map((other) => ({ ...brief(other), agent: other.agent })),
    rules: [...about('rules'), ...general('rules')].sort((a, b) => must(a) - must(b)).map(short),
    boundaries: p
      .list('architecture')
      .filter(({ from, to }) => (!from && !to) || [from, to].some((part) => part && touches(part)))
      .map(short),
    nodes: p
      .list('nodes')
      .filter((node) => touches(node.id))
      .map(short),
    gates: task
      ? rules.gatesOf(p, task).map((gate) => ({ ...short(gate), state: rules.stateOf(p, gate, { task }) }))
      : [],
    goals: chain('goals', stage?.goal).map(short),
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
      .map(short),
    sessions: newest(
      p.list('sessions').filter((session) => session.text && task && session.tasks?.includes(task.id))
    )
      .slice(0, 3)
      .map(short),
    info: p.list('info').map(short),
    general_memory: newest(general('memory')).map(short),
    // Titles are enough to know which of them to look up with project_list.
    general_decisions: newest(general('decisions').filter((decision) => decision.status === 'accepted')).map(
      brief
    ),
  }
  return fit(answer, parts, { general_memory: 20, general_decisions: 30 })
}

// Entries of one part that match, in pages.
export function page(entries, after) {
  const start = after ? entries.findIndex((entry) => entry.id === after) + 1 : 0
  if (after && !start) throw Error('Unknown page. Start again without after.')
  const rest = entries.slice(start).map(short)
  const found = []
  let room = ROOM
  for (const entry of rest) {
    if ((room -= sizeOf(entry) + 1) < 0 && found.length) break
    found.push(entry)
  }
  return { total: entries.length, entries: found, ...(found.length < rest.length && { more: found.at(-1).id }) }
}
