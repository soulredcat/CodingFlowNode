import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parse } from '../desktop/bridge/project/schema.mjs'
import { currentPhase, directive, gapsOf, nextStep } from '../desktop/bridge/project/direction.mjs'
import { agent, folder, proof } from './agent.mjs'

const project = (parts) => parse(JSON.stringify({ version: 1, project: 'Shop', ...parts }))
const ids = (entries) => entries.map(({ id }) => id)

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
  assert.match(text, /^Absolute: CodingFlowNode is only a helper.*\nProject: Shop/)
  assert.match(text, /\nNext: Claim first "First"/)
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
  const tasks = [{ id: 't', title: 'Pay', phase: 'a', status: 'done' }]
  const done = project({ ...base, gates: [], tasks, evidence: [proof({ id: 'e', tasks: ['t'] })] })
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
    gates: [{ id: 'h', title: 'Quick', applies: 'phase', phase: 'a', check: 'npm run bench', proof: 'reported' }],
    evidence: [proof({ id: 'e', tasks: ['x'] })],
  }
  writeFileSync(file, JSON.stringify({ version: 1, project: 'Shop', ...plan }))
  const me = await agent(t, file, 'me')
  for (const id of ['y', 'z'])
    for (const status of ['doing', 'review', 'done'])
      await assert.rejects(me.call('task_report', { id, status }), /cannot start yet\. Gate h "Quick" after a "A"/)
  await me.call('task_report', { id: 'z', status: 'todo', reason: 'It comes later.' })
  await me.save('evidence', { title: 'Slow', kind: 'benchmark', result: 'failed', gate: 'h', phase: 'a' })
  const check = await me.call('project_check')
  assert.match(check.next, /^Get h "Quick" of a "A" to pass\. It needs passed evidence: npm run bench\./)
  assert.deepEqual(check.attention, [{ section: 'roadmap', id: 'a', text: 'Its last check failed: Quick' }])
  const fast = await me.save('evidence', {
    title: 'Fast',
    kind: 'benchmark',
    result: 'passed',
    gate: 'h',
    phase: 'a',
  })
  assert.match(fast.next, /^Claim y "Y"/)
  const evidence = [{ title: 'It works', result: 'passed' }]
  const { next, task } = await me.call('task_report', { id: 'y', status: 'done', evidence })
  assert.equal(task.agent, 'me')
  assert.match(next, /^Claim z "Z" for phase "B"/)
  await me.call('task_report', { id: 'z', status: 'done', evidence })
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
    evidence: [proof({ id: 'e', tasks: ['x', 'y'] })],
  })
  const [open, done] = [project(parts('todo')), project(parts('done'))]
  assert.match(nextStep(open), /^Claim y/)
  assert.match(nextStep(done), /^Check i "Lost cents", because its tasks are done\. Set it to fixed/)
  assert.ok(gapsOf(done).some(({ id, text }) => id === 'i' && text.startsWith('Its tasks are done.')))
  assert.ok(!gapsOf(open).some(({ id }) => id === 'i'))
})
