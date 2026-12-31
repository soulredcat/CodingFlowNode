import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { agent, setup } from './agent.mjs'

const passed = [{ title: 'Ok', kind: 'test', result: 'passed' }]
const parts = ['shop', 'store', 'db']
const node = (id, type, parent) => ({ id, label: id, type, ...(parent && { parent }) })
const nodes = parts.flatMap((part) => [
  node(part, 'folder'),
  node(part + '/a.ts', 'file', part),
  ...Array.from({ length: 130 }, (_, at) => node(`${part}/a.ts::f${at}`, 'function', part + '/a.ts')),
])

// A shop and a store that must not use the tables, and a map that the test can change.
async function start(t) {
  const it = await setup(t)
  const map = it.file.replace('.project.json', '.json')
  // Maps are written after the work, so their time has to be later than the claim.
  const draw = (links, { target = map, late = 2 } = {}) => {
    const edges = links.map(([from, to]) => ({
      from: from.replace(':', '/a.ts::f'),
      to: to.replace(':', '/a.ts::f'),
      type: 'calls',
    }))
    writeFileSync(target, JSON.stringify({ version: 1, project: 'shop', nodes, edges }))
    const time = Date.now() / 1000 + late
    utimesSync(target, time, time)
  }
  const plan = [
    { part: 'architecture', id: 'b1', fields: { title: 'The shop reads no tables', from: 'shop', to: 'db' } },
    { part: 'architecture', id: 'b2', fields: { title: 'The store reads no tables', from: 'store', to: 'db' } },
    { part: 'tasks', id: 't', fields: { title: 'Sell', nodes: ['shop'] } },
    { part: 'tasks', id: 'u', fields: { title: 'Pack', nodes: ['store'] } },
    { part: 'tasks', id: 'v', fields: { title: 'Somewhere' } },
  ]
  await it.me.call('project_save', { entries: plan })
  const finish = (who, id, status = 'done') => who.call('task_report', { id, status, evidence: passed })
  return { ...it, map, draw, finish }
}

test('work that adds a link across a boundary is not finished', async (t) => {
  const { file, me, read, map, draw, finish } = await start(t)
  draw([
    ['shop:1', 'db:1'],
    ['shop:2', 'store:2'],
  ])
  const { attention } = await me.call('project_start')
  assert.deepEqual(attention, [
    {
      section: 'architecture',
      id: 'b1',
      text: 'The map has 1 link across it, such as shop/a.ts::f1 → db/a.ts::f1 (calls)',
    },
  ])
  const claimed = await me.call('task_claim', { id: 't' })
  assert.match(claimed.broken_already[0], /^b1: The map has 1 link/)
  assert.equal(claimed.claimed.crossings, undefined)
  assert.equal((await me.call('task_claim', { id: 'u' })).broken_already, undefined)
  await me.call('task_report', { id: 'u', status: 'todo', reason: 'Later' })
  // The old link is known. Two new ones are not.
  draw([
    ['shop:1', 'db:1'],
    ['shop:3', 'db:1'],
    ['shop:1', 'db:4'],
  ])
  const refusal =
    /breaks the architecture\. b1 "The shop reads no tables": shop\/a\.ts::f1 → db\/a\.ts::f4 \(calls\), shop\/a\.ts::f3 → db\/a\.ts::f1 \(calls\)\. Remove these links/
  for (const status of ['done', 'review']) await assert.rejects(finish(me, 't', status), refusal)
  assert.deepEqual([read().tasks[0].status, read().evidence], ['doing', undefined])
  // Neither a second claim nor another agent makes the new links old ones.
  await me.call('task_claim', { id: 't' })
  const you = await agent(t, file, 'you')
  await you.call('task_claim', { id: 't', take_over: true })
  await assert.rejects(finish(you, 't'), refusal)
  await assert.rejects(me.save('tasks', { crossings: [] }, 't'), /The tools fill in crossings/)
  draw([['shop:1', 'db:1']])
  assert.equal((await finish(you, 't')).task.status, 'done')
  assert.equal(read().tasks[0].crossings, undefined)
  // Work that starts again answers for what comes after that.
  draw([
    ['shop:1', 'db:1'],
    ['shop:5', 'db:5'],
  ])
  await you.call('task_claim', { id: 't', take_over: true })
  await finish(you, 't')
  // What a task never claimed is still held against the symbols it names.
  await assert.rejects(me.save('tasks', { title: 'Late', nodes: ['shop'], status: 'done' }), /passed evidence/)
  await me.call('project_save', {
    entries: [{ part: 'tasks', id: 'late', fields: { title: 'Late', nodes: ['shop'] } }],
  })
  await me.call('task_report', { id: 'late', evidence: passed })
  await assert.rejects(finish(me, 'late'), /breaks the architecture.* Nobody claimed the task before/)
  // It is the same for work that is only written down once it is done.
  const past = (nodes) =>
    me.call('project_save', {
      entries: [
        { part: 'tasks', id: 'past', fields: { title: 'Earlier', nodes, status: 'done' } },
        { part: 'evidence', fields: { ...passed[0], tasks: ['past'] } },
      ],
    })
  await assert.rejects(past(['shop']), /breaks the architecture/)
  await past(['store'])
  // Where nobody knows what was there before, only the symbols of the task count.
  await me.call('task_report', { id: 'u', evidence: passed })
  await finish(me, 'u')
  await you.end()
  const { stopped } = read().sessions.find(({ agent }) => agent === 'you')
  assert.deepEqual(stopped, { boundary: 1 })
  rmSync(map)
})

test('nobody answers for the links of somebody else', async (t) => {
  const { file, me, draw, finish } = await start(t)
  const you = await agent(t, file, 'you')
  draw([])
  await me.call('task_claim', { id: 'v' })
  await you.call('task_claim', { id: 'u' })
  draw([['store:1', 'db:1']])
  await finish(me, 'v')
  // Two tasks for the same part cannot excuse each other.
  await me.save('tasks', { title: 'Label', nodes: ['store'] }, 'w')
  await me.call('task_claim', { id: 'w' })
  await assert.rejects(finish(you, 'u'), /b2 "The store reads no tables"/)
  // Other work of the same agent answers for its own links too.
  await me.call('task_claim', { id: 'v', take_over: true })
  draw([
    ['store:1', 'db:1'],
    ['store:9', 'db:9'],
  ])
  await finish(me, 'v')
  await me.call('task_report', { id: 'w', status: 'todo', reason: 'Later' })
  // Without somebody at work there, it can only come from this task.
  await you.call('task_report', { id: 'u', status: 'todo', reason: 'Later' })
  await me.call('task_claim', { id: 't' })
  draw([
    ['store:1', 'db:1'],
    ['store:2', 'db:1'],
  ])
  await assert.rejects(finish(me, 't'), /store\/a\.ts::f2 → db/)
  // A boundary that was drawn during the work says nothing about what was there before.
  draw([
    ['store:1', 'db:1'],
    ['shop:1', 'store:1'],
  ])
  await me.save('architecture', { title: 'No store in the shop', from: 'shop', to: 'store' }, 'b3')
  await finish(me, 't')
})

test('of many old links only the number counts', async (t) => {
  const { me, read, draw, finish } = await start(t)
  const many = Array.from({ length: 120 }, (_, at) => ['shop:' + at, 'db:' + at])
  draw(many)
  await me.call('task_claim', { id: 't' })
  assert.deepEqual(read().tasks[0].crossings, ['b1 #120'])
  draw([...many, ['shop:121', 'db:1']])
  await assert.rejects(finish(me, 't'), /breaks the architecture/)
  // The number belongs to one boundary and says nothing about the other one.
  draw([...many.slice(1), ['store:1', 'db:1']])
  await assert.rejects(finish(me, 't'), /architecture\. b2 /)
  draw(many.slice(1))
  await me.call('task_claim', { id: 'u' })
  await finish(me, 't')
  assert.equal(read().tasks[0].crossings, undefined)
})

test('a map that cannot tell anything holds nobody up, but says so', async (t) => {
  const { file, me, map, draw, finish } = await start(t)
  assert.match((await me.call('project_check')).architecture, /There is no map beside the project file/)
  await me.call('task_claim', { id: 't' })
  assert.match((await finish(me, 't')).architecture, /^Not checked\. There is no map/)
  // What the first map shows may be old, unless it starts at what the task names.
  await me.call('task_claim', { id: 'v' })
  draw([['store:1', 'db:1']])
  assert.equal((await finish(me, 'v')).architecture, undefined)
  draw([], { late: -100 })
  await me.call('task_claim', { id: 'u' })
  assert.match((await finish(me, 'u')).architecture, /the map is older than this work/)
  // The packed map is read as it is, and the newest one counts.
  draw([['shop:1', 'db:1']])
  const packed = map.replace('.json', '.cfn')
  execFileSync(resolve('target/release/cfn-pack'), [map, packed], { stdio: 'ignore' })
  draw([], { late: -100 })
  utimesSync(packed, Date.now() / 1000 + 5, Date.now() / 1000 + 5)
  assert.match((await me.call('project_check')).attention.map(({ text }) => text).join(), /1 link across it/)
  writeFileSync(map, 'no map')
  utimesSync(map, Date.now() / 1000 + 9, Date.now() / 1000 + 9)
  assert.match((await me.call('project_check')).architecture, /could not be read/)
  assert.ok(readFileSync(file, 'utf8').length)
})

test('a script can check the boundaries', async (t) => {
  const { file, me, draw } = await start(t)
  const check = () => {
    const { status, stdout } = spawnSync(process.execPath, ['desktop/bridge/client.cjs', file, '--architecture'], {
      encoding: 'utf8',
    })
    return [
      status,
      stdout
        .trim()
        .split('\n')
        .map((line) => line.split(' ')[0]),
      stdout,
    ]
  }
  assert.deepEqual(check().slice(0, 2), [1, ['unknown', 'unknown']])
  draw([['shop:1', 'store:1']])
  assert.deepEqual(check().slice(0, 2), [0, ['kept', 'kept']])
  draw([['shop:1', 'db:1']])
  assert.deepEqual(check().slice(0, 2), [1, ['broken', 'kept']])
  assert.match(check()[2], /b1 "The shop reads no tables"\. The map has 1 link across it, such as shop/)
  draw([])
  await me.save('architecture', { title: 'Gone', from: 'gone', to: 'db' })
  await me.save('architecture', { title: 'The API is small' })
  assert.deepEqual(check().slice(0, 2), [1, ['kept', 'kept', 'missing']])
})
