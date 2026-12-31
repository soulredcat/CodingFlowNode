import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parse } from '../desktop/bridge/project/schema.mjs'
import { currentPhase, directive, gapsOf, nextStep } from '../desktop/bridge/project/direction.mjs'
import { phaseProgress, phaseState, readyTasks, waitsFor } from '../desktop/bridge/project/rules.mjs'
import { reasonsFor } from '../desktop/bridge/project/reasons.mjs'
import { goalOf, tasksOf, treeOf } from '../desktop/bridge/project/tree.mjs'
import { agent, folder } from './agent.mjs'

const project = (parts) => parse(JSON.stringify({ version: 1, project: 'Shop', ...parts }))
const ids = (entries) => entries.map(({ id }) => id)

test('phases hold phases and tasks as deep as a plan needs', () => {
  const deep = 3000
  const roadmap = Array.from({ length: deep }, (_, i) => ({
    id: 'p' + i,
    title: 'P',
    ...(i && { parent: 'p' + (i - 1) }),
  }))
  const tasks = Array.from({ length: deep }, (_, i) => ({
    id: 't' + i,
    title: 'T',
    ...(i ? { parent: 't' + (i - 1) } : { phase: 'p' + (deep - 1) }),
  }))
  const p = project({
    goals: [{ id: 'g', title: 'G' }],
    roadmap: [{ ...roadmap[0], goal: 'g' }, ...roadmap.slice(1)],
    tasks,
  })
  const { phases, tasks: outline } = treeOf(p)
  assert.equal(phases.places.get('p0').below, deep - 1)
  assert.equal(outline.places.get('t1').below, deep - 2)
  assert.equal(phases.places.get('p' + (deep - 1)).depth, deep - 1)
  assert.equal(phases.places.get('p2').number, '1.1.1')
  // Only the innermost subtask is work, and it belongs to every phase around it.
  assert.deepEqual(phaseProgress(p, 'p0'), { total: 1, done: 0, proven: 0 })
  assert.equal(tasksOf(p, 'p0').length, deep)
  assert.deepEqual(ids(readyTasks(p)), ['t' + (deep - 1)])
  assert.equal(currentPhase(p).id, 'p' + (deep - 1))
  assert.equal(goalOf(p, 'p' + (deep - 1)), 'g')
})

test('a phase is done only when everything inside it is', () => {
  const roadmap = [
    { id: 'a', title: 'A' },
    { id: 'a1', title: 'A1', parent: 'a' },
    { id: 'a2', title: 'A2', parent: 'a' },
    { id: 'b', title: 'B' },
  ]
  const task = (id, phase, status, more) => ({ id, title: id.toUpperCase(), phase, status, ...more })
  const gates = [
    { id: 'g', title: 'Load test', applies: 'phase' },
    { id: 'h', title: 'Review', applies: 'phase', phase: 'a1' },
  ]
  const passed = (gate, phase) => ({ id: gate + phase, title: 'Ok', result: 'passed', gate, phase })
  const state = (tasks, evidence = []) => {
    const p = project({ roadmap, tasks, gates, evidence })
    return { p, states: ['a', 'a1', 'a2', 'b'].map((id) => phaseState(p, id)) }
  }
  const work = [task('x', 'a1', 'done'), task('y', 'a2', 'todo'), task('z', 'b', 'todo')]
  const first = state(work)
  assert.deepEqual(first.states, ['active', 'gate', 'planned', 'planned'])
  // The gate after a sub-phase holds back the next one, and what comes after the outer phase.
  assert.deepEqual(waitsFor(first.p, first.p.get('tasks', 'y')), ['Gate h "Review" after a1 "A1" has not passed.'])
  assert.equal(waitsFor(first.p, first.p.get('tasks', 'z')).length, 2)
  const second = state([work[0], task('y', 'a2', 'done'), work[2]], [passed('h', 'a1')])
  assert.deepEqual(second.states, ['gate', 'done', 'done', 'planned'])
  assert.deepEqual(reasonsFor(second.p, 'roadmap', second.p.get('roadmap', 'a')), [
    'Gate g "Load test" needs passed evidence.',
  ])
  assert.deepEqual(waitsFor(second.p, second.p.get('tasks', 'z')), [
    'Gate g "Load test" after a "A" has not passed.',
  ])
  assert.equal(state([work[0], task('y', 'a2', 'done')], [passed('h', 'a1'), passed('g', 'a')]).states[0], 'done')
  // An empty sub-phase still has to be planned.
  assert.equal(state([work[0]], [passed('h', 'a1'), passed('g', 'a')]).states[0], 'active')
})

test('a plan that leads in circles is still shown', () => {
  const p = project({
    roadmap: [
      { id: 'a', title: 'A', parent: 'b' },
      { id: 'b', title: 'B', parent: 'a' },
      { id: 'c', title: 'C', parent: 'c' },
      { id: 'd', title: 'D', parent: 'gone' },
    ],
    tasks: [{ id: 't', title: 'T', phase: 'b', parent: 't' }],
  })
  assert.deepEqual(ids(treeOf(p).phases.order).sort(), ['a', 'b', 'c', 'd'])
  assert.equal(phaseState(p, 'a'), 'planned')
  assert.deepEqual(ids(tasksOf(p, 'a')), ['t'])
})

test('every open phase and task says why', () => {
  const p = project({
    roadmap: [
      { id: 'a', title: 'A' },
      { id: 'a1', title: 'A1', parent: 'a' },
      { id: 'b', title: 'B', reason: 'Waits for the owner' },
    ],
    tasks: [
      { id: 't1', title: 'One', phase: 'a1', status: 'blocked', reason: 'The bank does not answer' },
      { id: 't2', title: 'Two', phase: 'a1', status: 'blocked' },
      { id: 't3', title: 'Three', phase: 'a1', needs: ['t1'] },
      { id: 't4', title: 'Four', phase: 'a1' },
      { id: 't5', title: 'Five', phase: 'a1', status: 'done' },
      { id: 't6', title: 'Six', phase: 'a1', status: 'review' },
    ],
    issues: [{ id: 'i', title: 'Offline', kind: 'blocker', tasks: ['t1'] }],
  })
  const why = (id) => reasonsFor(p, 'tasks', p.get('tasks', id))
  assert.deepEqual(why('t1'), ['The bank does not answer', 'Blocker i "Offline" is open.'])
  assert.deepEqual(why('t2'), ['It is blocked, but nobody wrote down why.'])
  assert.deepEqual(why('t3'), ['Task t1 "One" is not done.'])
  assert.deepEqual(why('t4'), ['Nobody has started it.'])
  assert.deepEqual(why('t5'), [])
  assert.deepEqual(why('t6'), ['It waits for a review.'])
  const phase = (id) => reasonsFor(p, 'roadmap', p.get('roadmap', id))
  assert.deepEqual(phase('a'), [
    'Task t1 "One" is blocked: The bank does not answer',
    'Task t2 "Two" is blocked: It is blocked, but nobody wrote down why.',
    '1 of 1 sub-phase is open.',
    '5 of 6 tasks are open, 1 of them in progress.',
  ])
  assert.deepEqual(phase('b'), ['Waits for the owner', 'It has no tasks yet.'])
})

test('reasons come from discussions, subtasks and gates around a phase', () => {
  const p = project({
    roadmap: [
      { id: 'a', title: 'A' },
      { id: 'b', title: 'B', parent: 'a' },
    ],
    tasks: [
      { id: 'whole', title: 'Whole', phase: 'b', status: 'blocked', reason: 'No driver' },
      { id: 'part', title: 'Part', parent: 'whole' },
      { id: 'next', title: 'Next', phase: 'a' },
      { id: 'inner', title: 'Inner', parent: 'next' },
    ],
    gates: [{ id: 'g', title: 'Review', phase: 'a' }],
    discussions: [
      { id: 'd', title: 'Which driver?', tasks: ['whole'] },
      { id: 'e', title: 'Which order?', phase: 'b' },
    ],
  })
  const why = (section, id) => reasonsFor(p, section, p.get(section, id))
  assert.deepEqual(why('tasks', 'whole').slice(0, 2), [
    'No driver',
    'Discussion d "Which driver?" is not settled.',
  ])
  // The gate of an outer phase counts for every task inside.
  assert.match(why('tasks', 'whole').at(-1), /^Gate g "Review" needs passed evidence/)
  assert.deepEqual(why('tasks', 'next'), ['1 of 1 subtask is open.'])
  // A task that is blocked as a whole holds back every phase around it.
  assert.deepEqual(why('roadmap', 'b').slice(0, 2), [
    'Discussion e "Which order?" is not settled.',
    'Task whole "Whole" is blocked: No driver',
  ])
  assert.equal(why('roadmap', 'a')[0], 'Task whole "Whole" is blocked: No driver')
})

test('the direction stays short in a project that wrote down a lot', () => {
  const many = (name, more) =>
    Array.from({ length: 30 }, (_, i) => ({ id: name + i, title: name.repeat(25) + i, ...more }))
  const p = project({
    summary: 'long '.repeat(300),
    goals: many('goal'),
    limits: many('limit'),
    rules: many('rule', { level: 'must' }),
    roadmap: [{ id: 'phase', title: 'phase '.repeat(40) }],
    tasks: [{ id: 'first', title: 'First', phase: 'phase' }],
  })
  const text = directive(p)
  assert.ok(text.length < 2200, String(text.length))
  assert.match(text, /^Project: Shop/)
  assert.match(text, /\nNext: Claim first "First"/)
})

test('agents solve a blocker together', async (t) => {
  const file = join(folder(t), 'shop.project.json')
  const read = () => JSON.parse(readFileSync(file, 'utf8'))
  const [one, two] = [await agent(t, file, 'one'), await agent(t, file, 'two')]
  await one.call('project_save', {
    entries: [
      { part: 'tasks', id: 'pay', fields: { title: 'Pay', phase: 'inner' } },
      { part: 'tasks', id: 'print', fields: { title: 'Print', phase: 'inner', priority: 'low' } },
      { part: 'roadmap', id: 'inner', fields: { title: 'Inner', parent: 'outer' } },
      { part: 'roadmap', id: 'outer', fields: { title: 'Outer', goal: 'sell' } },
      { part: 'goals', id: 'sell', fields: { title: 'Sell', criteria: [{ text: 'Somebody paid' }] } },
      { part: 'issues', id: 'bank', fields: { title: 'The bank is offline', kind: 'blocker', tasks: ['pay'] } },
    ],
  })
  await one.call('task_claim', { id: 'pay' })
  const report = await one.call('task_report', { id: 'pay', status: 'blocked', reason: 'No answer from the bank' })
  assert.match(report.discuss, /Open a discussion/)
  await assert.rejects(one.call('discuss', { title: 'Bank', text: 'It is offline' }), /Name the tasks/)
  await assert.rejects(one.save('discussions', { title: 'Bank', outcome: 'Wait' }), /Use discuss/)
  const { discussion } = await one.call('discuss', {
    title: 'Bank',
    text: 'It is offline. Wait?',
    tasks: ['pay'],
    issues: ['bank'],
  })
  assert.equal(discussion.messages, 1)
  // The other agent is asked to help before it takes new work. The one who asked is not.
  assert.match((await two.call('project_check')).next, /Help to solve discussion discussion1 "Bank"/)
  assert.doesNotMatch((await one.call('project_check')).next, /discussion1/)
  const id = discussion.id
  await two.call('discuss', { id, kind: 'objection', text: 'Waiting takes days. Use the test bank.' })
  assert.match((await one.call('project_check')).next, /Read discussion discussion1 "Bank". two wrote last/)
  await assert.rejects(one.call('discuss', { id, outcome: 'We wait' }), /objection by somebody else/)
  await assert.rejects(one.call('discuss', { id, text: 'Fine', unblocks: true }), /needs an outcome/)
  const context = await two.call('project_context', { task: 'pay' })
  assert.deepEqual(
    context.discussions[0].messages.map(({ by }) => by),
    ['one', 'two']
  )
  const settled = await one.call('discuss', {
    id,
    kind: 'agreement',
    text: 'It works.',
    outcome: 'Use the test bank',
    unblocks: true,
  })
  assert.deepEqual(settled.unblocked, ['pay "Pay"'])
  const { tasks, issues, notes, discussions } = read()
  assert.deepEqual([issues[0].status, issues[0].fix], ['fixed', 'Use the test bank'])
  assert.deepEqual([tasks[0].status, tasks[0].reason, tasks[0].agent], ['todo', undefined, undefined])
  // Why it was open stays on record.
  assert.match(notes[0].title, /No answer from the bank/)
  assert.deepEqual([discussions[0].status, discussions[0].messages.length], ['settled', 3])
  assert.equal((await two.call('task_claim')).claimed.id, 'pay')
})

test('a blocker that something else still holds back stays blocked', async (t) => {
  const file = join(folder(t), 'shop.project.json')
  const me = await agent(t, file)
  await me.save('tasks', { title: 'Pay' }, 'pay')
  await me.save('issues', { title: 'No key', kind: 'blocker', tasks: ['pay'] }, 'key')
  await me.save('issues', { title: 'Offline', kind: 'blocker', tasks: ['pay'] }, 'offline')
  await me.call('task_report', { id: 'pay', status: 'blocked' })
  await me.call('discuss', { title: 'Key', text: 'Where is it?', issues: ['key'] })
  const settled = await me.call('discuss', { id: 'discussion1', outcome: 'In the vault', unblocks: true })
  assert.deepEqual([settled.unblocked, settled.still_blocked], [[], ['pay "Pay" by offline "Offline"']])
})

test('the next step and the gaps leave nothing to guess', () => {
  assert.match(nextStep(project({})), /Write down what the owner wants/)
  const goals = [{ id: 'g', title: 'Sell', criteria: [{ text: 'Sold' }] }]
  assert.match(nextStep(project({ goals, requests: [{ id: 'r', title: 'Gifts' }] })), /Plan r "Gifts"/)
  const base = {
    goals,
    roadmap: [{ id: 'a', title: 'A', goal: 'g' }],
    limits: [{ id: 'l', title: 'No accounts' }],
    gates: [{ id: 'q', title: 'Tests' }],
  }
  const ready = project({ ...base, tasks: [{ id: 't', title: 'Pay', phase: 'a' }] })
  assert.equal(nextStep(ready), 'Claim t "Pay" for phase "A" and goal "Sell".')
  assert.deepEqual(gapsOf(ready), [])
  assert.match(
    nextStep(
      project({ ...base, tasks: [{ id: 't', title: 'Pay', phase: 'a', status: 'blocked', reason: 'No key' }] })
    ),
    /Open a discussion .* t "Pay": No key/
  )
  // Leftovers do not keep the plan in an old phase.
  const later = project({
    ...base,
    roadmap: [...base.roadmap, { id: 'b', title: 'B', goal: 'g' }],
    tasks: [
      { id: 't', title: 'Old', phase: 'a', priority: 'low' },
      { id: 'u', title: 'New', phase: 'b' },
    ],
  })
  assert.equal(currentPhase(later).id, 'b')
  assert.match(nextStep(later), /^Claim u/)
  const done = project({ ...base, gates: [], tasks: [{ id: 't', title: 'Pay', phase: 'a', status: 'done' }] })
  assert.match(nextStep(done), /still needs "Sold"/)
  assert.deepEqual(
    gapsOf(done).map(({ section }) => section),
    ['goals', 'gates']
  )
})

test('a gate cannot be passed by, and becomes the next step before leftovers', async (t) => {
  const file = join(folder(t), 'shop.project.json')
  const plan = {
    goals: [{ id: 'g', title: 'Sell', criteria: [{ text: 'Paid', done: false }] }],
    roadmap: [
      { id: 'a', title: 'A', goal: 'g' },
      { id: 'b', title: 'B', goal: 'g' },
      { id: 'c', title: 'C', goal: 'g' },
    ],
    tasks: [
      { id: 'x', title: 'X', phase: 'a', status: 'done' },
      { id: 'later', title: 'Later', phase: 'a', priority: 'low' },
      { id: 'y', title: 'Y', phase: 'b' },
      { id: 'z', title: 'Z', phase: 'b', status: 'blocked', reason: 'Too early' },
    ],
    gates: [{ id: 'h', title: 'Quick', applies: 'phase', phase: 'a', check: 'npm run bench' }],
  }
  writeFileSync(file, JSON.stringify({ version: 1, project: 'Shop', ...plan }))
  const me = await agent(t, file, 'me')
  for (const id of ['y', 'z'])
    for (const status of ['doing', 'review', 'done'])
      await assert.rejects(me.call('task_report', { id, status }), /cannot start yet\. Gate h "Quick" after a "A"/)
  await me.call('task_report', { id: 'z', status: 'todo', reason: 'It comes later.' })
  assert.match((await me.call('project_check')).next, /^Get h "Quick" of a "A" to pass: npm run bench\./)
  await me.save('evidence', { title: 'Fast', kind: 'benchmark', result: 'passed', gate: 'h', phase: 'a' })
  const { next, task } = await me.call('task_report', { id: 'y', status: 'done' })
  assert.equal(task.agent, 'me')
  assert.match(next, /^Claim z "Z" for phase "B"/)
  await me.call('task_report', { id: 'z', status: 'done' })
  // Leftovers come last. A phase without tasks still has to be planned.
  assert.match((await me.call('project_check')).next, /^Claim later "Later"/)
})

test('a phase without tasks is planned before its gate counts', () => {
  const p = project({
    goals: [{ id: 'g', title: 'Sell' }],
    roadmap: [{ id: 'a', title: 'A' }],
    gates: [{ id: 'h', title: 'Quick', applies: 'phase' }],
    tasks: [{ id: 'later', title: 'Later', priority: 'low' }],
  })
  assert.match(nextStep(p), /^Claim later/)
})

test('phases change their order when the direction changes', async (t) => {
  const file = join(folder(t), 'shop.project.json')
  const me = await agent(t, file, 'me')
  const phase = (id, more) => ({ part: 'roadmap', id, fields: { title: id }, ...more })
  const task = (id, phase) => ({ part: 'tasks', id, fields: { title: id, phase } })
  await me.call('project_save', { entries: [phase('a'), phase('b'), task('x', 'a'), task('y', 'b')] })
  await me.save('goals', { title: 'Sell' })
  const order = () => JSON.parse(readFileSync(file, 'utf8')).roadmap.map(({ id }) => id)
  assert.match((await me.call('project_check')).next, /^Claim x/)
  await me.call('project_save', { part: 'roadmap', id: 'b', before: 'a' })
  assert.deepEqual(order(), ['b', 'a'])
  assert.match((await me.call('project_check')).next, /^Claim y/)
  // A new phase can start in the middle, also in front of one from the same call.
  await me.call('project_save', { entries: [phase('d', { before: 'c' }), phase('c', { before: 'a' })] })
  assert.deepEqual(order(), ['b', 'd', 'c', 'a'])
  await me.call('project_save', { entries: [phase('a', { before: 'b' }), phase('d', { before: 'a' })] })
  assert.deepEqual(order(), ['d', 'a', 'b', 'c'])
  for (const before of ['a', 'nothing'])
    await assert.rejects(
      me.call('project_save', { part: 'roadmap', id: 'a', before }),
      /has to name another entry/
    )
  await assert.rejects(me.call('project_save', { part: 'roadmap', id: 'a' }), /Pass either part and fields/)
})

test('an issue whose tasks are done asks for its fix', () => {
  const parts = (status) => ({
    goals: [{ id: 'g', title: 'Sell' }],
    tasks: [
      { id: 'x', title: 'X', status: 'done' },
      { id: 'y', title: 'Y', status },
    ],
    issues: [{ id: 'i', title: 'Lost cents', tasks: ['x', 'y'] }],
  })
  const [open, done] = [project(parts('todo')), project(parts('done'))]
  assert.match(nextStep(open), /^Claim y/)
  assert.match(nextStep(done), /^Check i "Lost cents", because its tasks are done\. Set it to fixed/)
  assert.ok(gapsOf(done).some(({ id, text }) => id === 'i' && text.startsWith('Its tasks are done.')))
  assert.ok(!gapsOf(open).some(({ id }) => id === 'i'))
})

test('a large plan answers quickly', () => {
  const roadmap = Array.from({ length: 1000 }, (_, i) => ({
    id: 'p' + i,
    title: 'P' + i,
    ...(i > 9 && { parent: 'p' + Math.floor(i / 10) }),
  }))
  const tasks = Array.from({ length: 9000 }, (_, i) => ({
    id: 't' + i,
    title: 'T' + i,
    phase: 'p' + (i % 1000),
    status: i % 3 ? 'todo' : 'done',
  }))
  const evidence = tasks.map(({ id }) => ({ id: 'e' + id, title: 'E', result: 'passed', tasks: [id] }))
  const gates = [
    { id: 'g', title: 'G', applies: 'phase', phase: 'p99' },
    { id: 'h', title: 'H' },
  ]
  const p = project({ roadmap, tasks, evidence, gates })
  const start = performance.now()
  nextStep(p)
  for (const phase of p.list('roadmap')) reasonsFor(p, 'roadmap', phase)
  for (const task of p.list('tasks')) reasonsFor(p, 'tasks', task)
  const time = performance.now() - start
  assert.ok(time < 3000, `took ${Math.round(time)} ms`)
})
