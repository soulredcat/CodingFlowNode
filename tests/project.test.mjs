import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { Store } from '../desktop/bridge/project/store.mjs'
import { agent, folder } from './agent.mjs'

const read = (file) => JSON.parse(readFileSync(file, 'utf8'))
const start = async (t, name) => {
  const file = join(folder(t), 'shop.project.json')
  return { file, me: await agent(t, file, name) }
}

test('agents that write at the same time lose nothing', async (t) => {
  const file = join(folder(t), 'shop.project.json')
  const agents = await Promise.all([1, 2, 3, 4, 5].map((n) => agent(t, file, 'agent ' + n)))
  await Promise.all(
    agents.map(async (me, n) => {
      for (let i = 0; i < 12; i++) await me.save('memory', { title: `Note ${n}.${i}` })
    })
  )
  const { memory, agents: known } = read(file)
  assert.equal(memory.length, 60)
  assert.equal(new Set(memory.map(({ id }) => id)).size, 60)
  assert.equal(new Set(memory.map(({ title }) => title)).size, 60)
  assert.equal(known.length, 5)
  await Promise.all(agents.map((me) => me.end()))
  assert.deepEqual(readdirSync(join(file, '..')), ['shop.project.json'])
  assert.ok(read(file).sessions.every((session) => session.ended_at))
})

test('a task goes to one agent only', async (t) => {
  const file = join(folder(t), 'shop.project.json')
  const agents = await Promise.all([1, 2, 3, 4, 5, 6].map(() => agent(t, file, 'claude-code')))
  for (const title of ['One', 'Two', 'Three']) await agents[0].save('tasks', { title })
  const answers = await Promise.allSettled(agents.map((me) => me.call('task_claim')))
  const claimed = answers.filter(({ status }) => status === 'fulfilled').map(({ value }) => value.claimed)
  assert.deepEqual(claimed.map(({ id }) => id).sort(), ['task1', 'task2', 'task3'])
  // Clients with one name are still different agents.
  assert.equal(new Set(claimed.map((task) => task.agent)).size, 3)
  const loser = agents[answers.findIndex(({ status }) => status === 'rejected')]
  await assert.rejects(loser.call('task_claim', { id: 'task1' }), /works on it/)
  await assert.rejects(loser.call('task_report', { id: 'task1', status: 'done' }), /take_over/)
  await loser.call('task_claim', { id: 'task1', take_over: true })
  assert.equal(read(file).tasks[0].status, 'doing')
})

test('work waits for what it needs, and done needs evidence for every gate', async (t) => {
  const { file, me } = await start(t)
  await me.save('roadmap', { title: 'Cart' })
  await me.save('roadmap', { title: 'Payment' })
  await me.save('gates', { title: 'Tests pass', proof: 'reported' })
  await me.save('gates', { title: 'Load test', applies: 'phase', phase: 'phase1', proof: 'reported' })
  await me.save('tasks', { title: 'Total', phase: 'phase1', steps: [{ text: 'Write' }, { text: 'Test' }] })
  await me.save('tasks', { title: 'Discount', phase: 'phase1', needs: ['task1'] })
  await me.save('tasks', { title: 'Pay', phase: 'phase2' })
  await assert.rejects(me.call('task_claim', { id: 'task2' }), /Total/)
  await assert.rejects(me.call('task_claim', { id: 'task3' }), /cannot start yet/)
  await me.call('task_claim', { id: 'task1' })
  await assert.rejects(me.call('task_report', { id: 'task1', status: 'done' }), /Write[\s\S]*Tests pass/)
  await assert.rejects(me.call('task_report', { id: 'task1', steps: [3] }), /2 steps/)
  // A failed check does not open a gate, and nothing of a refused report is kept.
  const failed = [{ title: 'Broken', kind: 'test', result: 'failed', gate: 'gate1' }]
  await assert.rejects(me.call('task_report', { id: 'task1', status: 'done', steps: [1, 2], evidence: failed }))
  assert.equal(read(file).evidence, undefined)
  assert.equal(read(file).tasks[0].steps[0].done, undefined)
  const passed = [{ title: '12 tests', kind: 'test', result: 'passed', gate: 'gate1' }]
  const report = await me.call('task_report', { id: 'task1', status: 'done', steps: [1, 2], evidence: passed })
  assert.deepEqual(report.now_ready, [{ id: 'task2', title: 'Discount' }])
  await me.call('task_claim')
  const last = await me.call('task_report', { id: 'task2', status: 'done', evidence: passed })
  assert.equal(last.phase_gates[0].id, 'gate2')
  await assert.rejects(me.call('task_claim', { id: 'task3' }), /Load test/)
  await me.save('evidence', { title: '900 requests', result: 'passed', gate: 'gate2', phase: 'phase1' })
  assert.equal((await me.call('task_claim')).claimed.id, 'task3')
})

test('wrong entries are refused with a reason and change nothing', async (t) => {
  const { file, me } = await start(t)
  await me.save('tasks', { title: 'One' })
  await me.save('tasks', { title: 'Two', needs: ['task1'] })
  const before = readFileSync(file, 'utf8')
  const wrong = [
    [{ part: 'tasks', fields: { titel: 'x' } }, /titel/],
    [{ part: 'tasks', fields: { title: 'x', status: 'later' } }, /todo, doing/],
    [{ part: 'tasks', fields: { title: 'x', needs: ['task9'] } }, /task9/],
    [{ part: 'tasks', id: 'task1', fields: { needs: ['task2'] } }, /depend on itself/],
    [{ part: 'tasks', fields: { priority: 'high' } }, /title/],
    [{ part: 'plans', fields: { title: 'x' } }, /part must be one of/],
  ]
  for (const [args, reason] of wrong) await assert.rejects(me.call('project_save', args), reason)
  await assert.rejects(me.call('project_remove', { part: 'tasks', id: 'task1' }), /task2/)
  assert.equal(readFileSync(file, 'utf8'), before)
  await me.save('tasks', { needs: null }, 'task2')
  await me.call('project_remove', { part: 'tasks', id: 'task1' })
  assert.deepEqual(
    read(file).tasks.map(({ id, needs }) => [id, needs]),
    [['task2', undefined]]
  )
})

test('a file that somebody else edits is respected', async (t) => {
  const { file, me } = await start(t)
  const own = { version: 1, project: 'Shop', team: 'Blue', tasks: [{ id: 'a', title: 'By hand', points: 3 }] }
  writeFileSync(file, JSON.stringify(own))
  await me.call('task_claim', { id: 'a' })
  assert.equal(read(file).team, 'Blue')
  assert.equal(read(file).tasks[0].points, 3)
  // A half-written file is an error for the agent, and never a reason to start over.
  writeFileSync(file, '{"version": 1, "project": "Shop", "tasks": [')
  await assert.rejects(me.save('tasks', { title: 'New' }))
  assert.equal(readFileSync(file, 'utf8'), '{"version": 1, "project": "Shop", "tasks": [')
  await assert.rejects(me.call('project_list', { part: 'tasks' }))
})

test('a change waits until another one is finished', async (t) => {
  const file = join(folder(t), 'shop.project.json')
  const me = await agent(t, file)
  writeFileSync(file + '.lock', 'somebody else')
  let saved = false
  const change = me.save('notes', { title: 'Later' }).then(() => (saved = true))
  await new Promise((ok) => setTimeout(ok, 300))
  assert.equal(saved, false)
  assert.equal(readFileSync(file + '.lock', 'utf8'), 'somebody else')
  rmSync(file + '.lock')
  await change
  assert.equal(existsSync(file + '.lock'), false)
})

test('a lock that was left behind does not stop the others', async (t) => {
  const { file, me } = await start(t)
  writeFileSync(file + '.lock', 'gone')
  const old = Date.now() / 1000 - 60
  utimesSync(file + '.lock', old, old)
  await me.save('tasks', { title: 'One' })
  assert.deepEqual(readdirSync(join(file, '..')), ['shop.project.json'])
})

test('a session leaves its result for the next one', async (t) => {
  const { file, me } = await start(t, 'Claude Code')
  await me.call('project_start', { role: 'Backend', doing: 'Cart' })
  await me.save('tasks', { title: 'Total' })
  await me.call('task_claim')
  const { still_yours } = await me.call('project_end', { summary: 'Half of it works.', next: 'Round the total.' })
  assert.deepEqual(still_yours, [{ id: 'task1', title: 'Total' }])
  await me.end()
  const later = await agent(t, file, 'Claude Code')
  const { you, yours, last_sessions } = await later.call('project_start')
  assert.equal(you, 'claude-code')
  assert.equal(yours[0].id, 'task1')
  assert.equal(last_sessions[0].next, 'Round the total.')
  // A client that is stopped leaves as well.
  await later.end('SIGTERM')
  assert.ok(read(file).agents[0].left_at)
  // It only looked around, so there is no session to remember.
  assert.equal(read(file).sessions.length, 1)
  assert.ok(read(file).sessions.every((session) => session.ended_at && session.tasks?.length !== 0))
})

test('an agent gets what matters for its symbols and no more', async (t) => {
  const { me } = await start(t)
  await me.save('tasks', { title: 'Total', nodes: ['shop/src/cart.ts::total'] })
  await me.save('tasks', { title: 'Icons', nodes: ['app/icons'] })
  await me.save('rules', { title: 'No floats', nodes: ['shop/src'] })
  await me.save('rules', { title: 'Short names', nodes: ['app'] })
  await me.save('rules', { title: 'English only' })
  await me.save('nodes', { title: 'Adds up the cart' }, 'shop/src/cart.ts::total')
  await me.save('architecture', { title: 'The shop does not use the app', from: 'shop', to: 'app' })
  for (let i = 1; i <= 80; i++) await me.save('decisions', { title: 'Decision ' + i, why: 'x'.repeat(900) })
  const found = await me.call('project_context', { task: 'task1' })
  assert.deepEqual(
    found.rules.map(({ title }) => title),
    ['No floats', 'English only']
  )
  assert.equal(found.nodes[0].title, 'Adds up the cart')
  assert.equal(found.boundaries.length, 1)
  assert.equal(found.general_decisions[0].title, 'Decision 80')
  assert.equal(found.omitted.general_decisions, 50)
  assert.ok(JSON.stringify(found).length < 24000)
  // The folder of one app limits what an agent takes.
  assert.equal((await me.call('task_claim', { node: 'app' })).claimed.title, 'Icons')
  // One task at a time, so that nothing stays half done.
  await assert.rejects(me.call('task_claim'), /still work on task2 "Icons"/)
  await assert.rejects(me.call('task_report', { id: 'task2', status: 'todo' }), /Say in reason/)
  await me.call('task_report', { id: 'task2', status: 'todo', reason: 'The designer is away' })
  await assert.rejects(me.call('task_claim', { node: 'web' }), /No task is ready in web/)
  const pages = await me.call('project_list', { part: 'decisions' })
  assert.equal(pages.total, 80)
  const rest = await me.call('project_list', { part: 'decisions', after: pages.more })
  assert.equal(rest.entries[0].id, 'decision' + (pages.entries.length + 1))
})

test('the path of a map leads to its project file', async (t) => {
  const path = folder(t)
  const me = await agent(t, join(path, 'shop.cfn'))
  await me.save('goals', { title: 'Sell' })
  assert.deepEqual(readdirSync(path), ['shop.project.json'])
  const { tools } = await me.ask('tools/list')
  assert.ok(tools.some(({ name }) => name === 'project_start') && tools.some(({ name }) => name === 'map_status'))
})

test('a file that is too large stays as it is', async (t) => {
  const { file, me } = await start(t)
  const large = JSON.stringify({ version: 1, project: 'Shop', notes: 'x'.repeat(64 * 1024 * 1024) })
  writeFileSync(file, large)
  await assert.rejects(me.save('tasks', { title: 'One' }), /64 MiB/)
  assert.equal(readFileSync(file, 'utf8').length, large.length)
})

test('a change that lost its lock starts again from the latest version', (t) => {
  const file = join(folder(t), 'shop.project.json')
  const [slow, fast] = [new Store(file), new Store(file)]
  let runs = 0
  slow.change((data) => {
    // The computer slept in the middle of a change, and somebody else went on.
    if (!runs++) {
      const old = Date.now() / 1000 - 60
      utimesSync(file + '.lock', old, old)
      fast.change((latest) => void (latest.memory = [{ id: 'memory1', title: 'From the other' }]))
    }
    data.memory = [...(data.memory ?? []), { id: 'slow', title: 'From the slow one' }]
  })
  assert.equal(runs, 2)
  assert.deepEqual(
    read(file).memory.map(({ id }) => id),
    ['memory1', 'slow']
  )
  assert.deepEqual(readdirSync(join(file, '..')), ['shop.project.json'])
})

test('the direction prints without a session, for hooks and scripts', async (t) => {
  const file = join(folder(t), 'shop.project.json')
  writeFileSync(file, JSON.stringify({ version: 1, project: 'Shop', goals: [{ id: 'g', title: 'Sell' }] }))
  const before = readFileSync(file, 'utf8')
  const run = spawnSync(process.execPath, ['desktop/bridge/client.cjs', file, '--brief'], { encoding: 'utf8' })
  assert.equal(run.status, 0)
  assert.match(
    run.stdout,
    /^Absolute: CodingFlowNode is only a helper.*\nProject: Shop\nNever: Write passwords.*\nAsk the owner first: .*\nGoals: Sell/
  )
  assert.match(run.stdout, /\nNext: /)
  assert.equal(readFileSync(file, 'utf8'), before)
})

test('a plan with mistakes names all of them at once and changes nothing', async (t) => {
  const file = join(folder(t), 'shop.project.json')
  const me = await agent(t, file)
  const task = (fields) => ({ part: 'tasks', fields: { title: 'Pay', ...fields } })
  const refusal = async (entries) =>
    (await me.call('project_save', { entries }).catch((error) => error)).message ?? 'saved'
  const first = await refusal([task({ id: 'a', priority: 'urgent', stage: 1 }), task(), task({ priority: 'now' })])
  assert.match(
    first,
    /^tasks "a": priority must be one of .* stage is unknown.* tasks "Pay": priority must be one of/
  )
  // Links are checked once all entries are there.
  const links = await refusal([task({ phase: 'x' }), task({ parent: 'y' }), task({ needs: ['z'] })])
  for (const id of ['x', 'y', 'z']) assert.ok(links.includes(`"${id}"`), links)
  const many = await refusal(Array.from({ length: 12 }, (_, i) => task({ phase: 'p' + i })))
  assert.match(many, /"p7"\. There are 4 more faults\.$/)
  assert.deepEqual((await me.call('project_list', { part: 'tasks' })).entries, [])
})
