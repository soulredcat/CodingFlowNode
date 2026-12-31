import {
  gatesAfter,
  partsOf,
  progressOf,
  problemsOf,
  readyTasks,
  phaseState,
  stateOf,
  waitsFor,
  missingFor,
} from './rules.mjs'
import { lastWord, openAbout } from './reasons.mjs'
import { nameOf } from './schema.mjs'
import { goalOf, inside, tasksOf, treeOf } from './tree.mjs'
/** @typedef {import('./schema.mjs').Project} Project @typedef {import('./schema.mjs').Entry} Entry */
/** @typedef {{ section: import('./schema.mjs').Section, id: string, text: string }} Finding */

const named = (entry) => `${entry.id} "${nameOf(entry)}"`
const quoted = (steps) => steps.map((step) => `"${step.text}"`).join(', ')

// The criteria and sub-goals that a goal still needs.
/** @param {Project} p @param {Entry} goal @returns {string[]} */
export function unmetBy(p, goal) {
  const parts = p.list('goals').filter((part) => part.parent === goal.id && part.status === 'open')
  return [
    ...(goal.criteria ?? []).filter((step) => !step.done).map((step) => `Criterion "${step.text}" is not met.`),
    ...parts.map((part) => `Sub-goal ${named(part)} is open.`),
  ]
}

// The phases that work towards a goal or one of its sub-goals.
/** @param {Project} p @param {string} goal @returns {Entry[]} */
export function phasesFor(p, goal) {
  const family = new Set([goal])
  for (let size = 0; size < family.size;) {
    size = family.size
    for (const { id, parent } of p.list('goals')) if (parent && family.has(parent)) family.add(id)
  }
  return p.list('roadmap').filter((phase) => family.has(goalOf(p, phase.id) ?? ''))
}

// The phases that are not finished. Those inside another one come before it, because it needs them.
/** @param {Project} p @returns {Entry[]} */
function openPhases(p) {
  const { phases } = treeOf(p)
  const depth = (phase) => phases.places.get(phase.id)?.depth ?? 0
  const end = (phase) => (phases.places.get(phase.id)?.at ?? 0) + (phases.places.get(phase.id)?.below ?? 0)
  return phases.order
    .filter((phase) => phaseState(p, phase.id) !== 'done')
    .sort((a, b) => end(a) - end(b) || depth(b) - depth(a))
}

// The phase that the project works on now: the first one that is not finished. Leftovers with a low priority do not
// keep the project there.
/** @param {Project} p @returns {Entry | undefined} */
export function currentPhase(p) {
  const { tasksIn } = treeOf(p)
  const open = openPhases(p)
  const left = (phase) => (tasksIn.get(phase.id) ?? []).filter((task) => task.status !== 'done')
  return (
    open.find((phase) => !left(phase).length || left(phase).some((task) => task.priority !== 'low')) ?? open[0]
  )
}

// The first gate that has to pass now, because nothing but leftovers is open before it.
/** @param {Project} p */
function dueGate(p) {
  for (const phase of openPhases(p)) {
    const work = tasksOf(p, phase.id).filter((task) => !partsOf(p, task).length)
    const empty = inside(treeOf(p).phases, phase.id).some(({ id }) => phaseState(p, id) === 'planned')
    if (empty || work.some((task) => task.status !== 'done' && task.priority !== 'low')) continue
    const gate = gatesAfter(p, phase.id).find((gate) => stateOf(p, gate, { phase: phase.id }) !== 'passed')
    if (gate) return { phase, gate }
  }
}

/** @param {Project} p @param {Entry} request */
const openTasksOf = (p, request) =>
  (request.tasks ?? []).map((id) => p.get('tasks', id)).filter((task) => task && task.status !== 'done')
/** @param {Project} p @param {Entry} request */
const answered = (p, request) =>
  request.status === 'open' &&
  (request.tasks?.length
    ? !openTasksOf(p, request).length
    : !!request.goal && p.get('goals', request.goal)?.status === 'done')

// An open issue whose tasks are all done was solved, or somebody forgot a part of it.
/** @param {Project} p @param {Entry} issue */
const handled = (p, issue) =>
  issue.status === 'open' &&
  !!issue.tasks?.length &&
  issue.tasks.every((id) => p.get('tasks', id)?.status === 'done')

// What leaves the direction of a project unclear. An agent would have to guess here.
/** @param {Project} p @returns {Finding[]} */
export function gapsOf(p) {
  /** @type {Finding[]} */
  const found = []
  /** @param {import('./schema.mjs').Section} section @param {string} text @param {Partial<Entry>} [entry] */
  const note = (section, text, entry) => found.push({ section, id: entry?.id ?? '', text })
  const [goals, phases, tasks] = [p.list('goals'), p.list('roadmap'), p.list('tasks')]
  for (const request of p.list('requests')) {
    if (request.status !== 'open') continue
    if (!request.goal && !request.tasks?.length) note('requests', 'Nothing is planned for it yet', request)
    else if (answered(p, request))
      note('requests', 'Its work is done. Compare it with the words of the owner and close it', request)
  }
  if (!goals.length) note('goals', 'No goal says what the project should achieve')
  for (const goal of goals) {
    if (goal.status !== 'open') continue
    const parts = goals.filter((part) => part.parent === goal.id)
    const unmet = (goal.criteria ?? []).filter((step) => !step.done)
    const towards = phasesFor(p, goal.id)
    if (!goal.criteria?.length && !parts.length)
      note('goals', 'Has no criteria, so nobody can tell when it is reached', goal)
    else if (!unmetBy(p, goal).length) note('goals', 'Everything it needs is there. Close it', goal)
    else if (towards.length && towards.every((phase) => phaseState(p, phase.id) === 'done') && unmet.length)
      note('goals', 'Its phases are done, but not ' + quoted(unmet), goal)
    if (phases.length && !towards.length) note('goals', 'No phase works towards it', goal)
  }
  const now = currentPhase(p)
  for (const phase of phases)
    if (!goalOf(p, phase.id) && !phase.parent && goals.length) note('roadmap', 'Names no goal', phase)
  if (now && phaseState(p, now.id) === 'planned' && !treeOf(p).tasksIn.has(now.id))
    note('roadmap', 'Comes next, but has no tasks', now)
  if (phases.length)
    for (const task of tasks)
      if (!treeOf(p).phaseOf.has(task.id) && !task.parent && task.status !== 'done')
        note('tasks', 'Belongs to no phase', task)
  for (const issue of p.list('issues')) {
    if (issue.status !== 'open' || issue.severity === 'low') continue
    const work = (issue.tasks ?? []).map((id) => p.get('tasks', id))
    if (handled(p, issue)) note('issues', 'Its tasks are done. Close it with its fix, or add a task', issue)
    else if (!work.some((task) => task && task.status !== 'done'))
      note('issues', 'No open task takes care of it', issue)
  }
  if (goals.length && !p.list('limits').length) note('limits', 'Nothing says what the project will not do')
  if (tasks.length && !p.list('gates').length) note('gates', 'No gate says which checks have to pass')
  return found
}

const writer = (p, entry) => {
  const agent = p.get('agents', lastWord(entry))
  return agent ? nameOf(agent) : 'Somebody'
}

// The one thing to do next, in words that leave no choice open.
/** @param {Project} p @param {string} [me] @returns {string} */
export function nextStep(p, me) {
  const tasks = p.list('tasks')
  const mine = tasks.find((task) => me && task.agent === me && task.status === 'doing')
  const talks = p.list('discussions').filter((entry) => entry.status === 'open' && lastWord(entry) !== me)
  // Somebody answered in a discussion about the own work.
  const answer = talks.find(
    (entry) => me && (entry.messages?.some(({ by }) => by === me) || (mine && entry.tasks?.includes(mine.id)))
  )
  if (answer)
    return `Read discussion ${named(answer)}. ${writer(p, answer)} wrote last. Answer with discuss, or settle it with an outcome.`
  if (mine) {
    const missing = missingFor(p, mine)
    return `Continue ${named(mine)}. ${missing.length ? 'Before it is done: ' + missing.slice(0, 3).join(' ') : 'Nothing is missing any more, so report it as done.'}`
  }
  const urgent = (task) =>
    Number(
      p
        .list('issues')
        .some(({ status, kind, tasks }) => status === 'open' && kind === 'blocker' && tasks?.includes(task.id))
    )
  if (!p.list('goals').length)
    return 'Write down what the owner wants before you start: save their words as a request, then goals with criteria, limits, phases and tasks. One call of project_save can hold all of them.'
  const solved = p.list('issues').find((issue) => handled(p, issue))
  if (solved)
    return `Check ${named(solved)}, because its tasks are done. Set it to fixed with its cause and fix, or add a task for what is left.`
  for (const request of p.list('requests')) {
    if (answered(p, request))
      return `Compare ${named(request)} with what was done, then set it to done or add what is missing.`
    if (request.status === 'open' && !request.goal && !request.tasks?.length)
      return `Plan ${named(request)}: link it to a goal, or add tasks for it.`
  }
  const stuck = (entry) =>
    entry.tasks?.some((id) => p.get('tasks', id)?.status === 'blocked') ||
    entry.issues?.some((id) => p.get('issues', id)?.kind === 'blocker' && p.get('issues', id)?.status === 'open')
  const help = talks.find(stuck)
  if (help) return `Help to solve discussion ${named(help)}, because it holds back work. Answer with discuss.`
  const silent = tasks.find((task) => {
    if (task.status !== 'blocked') return false
    const { issues, discussions } = openAbout(p, 'tasks', task.id)
    return !issues.length && !discussions.length
  })
  if (silent)
    return `Open a discussion with discuss about what blocks ${named(silent)}${silent.reason ? ': ' + silent.reason.split('\n')[0] : '. Nobody wrote down why.'}`
  const [blocker] = p.list('issues').filter((issue) => issue.status === 'open' && issue.kind === 'blocker')
  if (blocker && !tasks.some((task) => blocker.tasks?.includes(task.id) && task.status !== 'done'))
    return `Clear the blocker ${named(blocker)} first. Add a task for it and claim it.`
  const [ready] = readyTasks(p).sort((a, b) => urgent(b) - urgent(a))
  const due = dueGate(p)
  if (due && (!ready || ready.priority === 'low'))
    return `Get ${named(due.gate)} of ${named(due.phase)} to pass${due.gate.check ? ': ' + due.gate.check : ''}. Save the result as evidence with this gate and phase.`
  if (ready) {
    const phase = p.get('roadmap', treeOf(p).phaseOf.get(ready.id))
    const goal = p.get('goals', goalOf(p, phase?.id))
    const why = [phase && `phase "${nameOf(phase)}"`, goal && `goal "${nameOf(goal)}"`]
      .filter(Boolean)
      .join(' and ')
    return `Claim ${named(ready)}${why ? ' for ' + why : ''}.`
  }
  const waiting = tasks.filter((task) => task.status === 'todo')
  const active = tasks.filter((task) => ['doing', 'review', 'blocked'].includes(task.status ?? ''))
  if (waiting.length || active.length) {
    const held = waiting.flatMap((task) => waitsFor(p, task).slice(0, 1))
    return `Nothing can start now. ${[...new Set(held)].slice(0, 2).join(' ') || active.length + ' started tasks are not finished.'} Help to finish what is in progress, review or blocked.`
  }
  for (const goal of p.list('goals')) {
    if (goal.status !== 'open') continue
    const [unmet] = (goal.criteria ?? []).filter((step) => !step.done)
    if (unmet)
      return `All tasks are done, but ${named(goal)} still needs "${unmet.text}". Add tasks for it, or mark it as done if it is met.`
    if (!unmetBy(p, goal).length)
      return goal.criteria?.length
        ? `${named(goal)} has everything it needs. Set it to done.`
        : `Give ${named(goal)} criteria, or set it to done.`
  }
  return 'Everything planned is done. Ask the owner what comes next, and save the answer as a request.'
}

// The direction in a few lines. Agents get it before they ask for anything.
/** @param {Project} p @param {string} [me] @returns {string} */
export function directive(p, me) {
  const [room, lines] = [1700, /** @type {string[]} */ ([])]
  const add = (label, items) => {
    const text = items.filter(Boolean).join('; ')
    if (text) lines.push(`${label}: ${text}`.slice(0, 420))
  }
  const { total, done } = progressOf(p)
  const phase = currentPhase(p)
  const open = (section) => p.list(section).filter((entry) => entry.status === 'open')
  add('Project', [p.name + (p.summary ? '. ' + p.summary.split('\n')[0] : '')])
  add(
    'Goals',
    open('goals')
      .filter((goal) => !goal.parent)
      .map(nameOf)
  )
  add('Not part of it', p.list('limits').map(nameOf))
  add(
    'Rules',
    p
      .list('rules')
      .filter((rule) => rule.level === 'must' && !rule.nodes)
      .map(nameOf)
  )
  add('Now', [
    phase && nameOf(phase),
    total > 0 && `${done} of ${total} tasks done`,
    problemsOf(p).length > 0 && problemsOf(p).length + ' problems need attention',
  ])
  while (lines.join('\n').length > room) lines.splice(-2, 1)
  return [...lines, 'Next: ' + nextStep(p, me)].join('\n')
}
