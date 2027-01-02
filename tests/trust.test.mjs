import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { doubtsOf } from '../desktop/bridge/project/rules.mjs'
import { isSolved, trustOf } from '../desktop/bridge/project/proof.mjs'
import { parse } from '../desktop/bridge/project/schema.mjs'
import { sealOf } from '../desktop/bridge/project/seal.mjs'
import { agent, folder, proof } from './agent.mjs'

const read = (file) => JSON.parse(readFileSync(file, 'utf8'))
const start = async (t, ...names) => {
  const file = join(folder(t), 'shop.project.json')
  const agents = []
  for (const name of names) agents.push(await agent(t, file, name))
  return { file, agents, me: agents[0] }
}
const client = resolve('desktop/bridge/client.cjs')
const check = (file, ...args) =>
  spawnSync(process.execPath, [client, file, '--check', ...args], { encoding: 'utf8', cwd: dirname(file) })
const passed = (title, more) => ({ title, kind: 'test', result: 'passed', ...more })

test('a finished task needs everything that a claimed one needs, however it is written down', async (t) => {
  const { file, me } = await start(t, 'me')
  await me.call('project_save', {
    entries: [
      { part: 'roadmap', id: 'a', fields: { title: 'A' } },
      { part: 'roadmap', id: 'b', fields: { title: 'B' } },
      { part: 'gates', id: 'g', fields: { title: 'Load', applies: 'phase', phase: 'a', proof: 'reported' } },
      { part: 'gates', id: 'h', fields: { title: 'Tests', phase: 'a', proof: 'reported' } },
      { part: 'tasks', id: 'first', fields: { title: 'First', phase: 'a' } },
    ],
  })
  const before = readFileSync(file, 'utf8')
  const done = (fields, ...evidence) =>
    me.call('project_save', {
      entries: [
        { part: 'tasks', id: 'new', fields: { title: 'New', status: 'done', ...fields } },
        ...evidence.map((entry) => ({ part: 'evidence', fields: { ...passed('Ok'), tasks: ['new'], ...entry } })),
      ],
    })
  await assert.rejects(done({}), /needs passed evidence that shows the result/)
  await assert.rejects(done({ needs: ['first'] }, {}), /Task first "First" is not done/)
  await assert.rejects(done({ phase: 'b' }, {}), /Gate g "Load" after a "A" has not passed/)
  await assert.rejects(done({ phase: 'a' }, {}), /Gate h "Tests" needs passed evidence/)
  await assert.rejects(done({ steps: [{ text: 'Write' }] }, {}), /Step "Write" is open/)
  for (const status of ['doing', 'review']) await assert.rejects(done({ status }), /then use task_claim/)
  await assert.rejects(done({ done_at: '2020-01-01' }, {}), /The tools fill in done_at/)
  assert.equal(readFileSync(file, 'utf8'), before)
  await done({ phase: 'a', steps: [{ text: 'Write', done: true }] }, { gate: 'h' })
  const task = read(file).tasks.at(-1)
  assert.deepEqual([task.status, task.agent, !!task.done_at], ['done', 'me', true])
  // It stays finished until somebody opens it again.
  for (const fields of [{ needs: ['first'] }, { steps: [{ text: 'Test' }] }])
    await assert.rejects(me.save('tasks', fields, 'new'), /is done, and this would change that/)
  await assert.rejects(me.save('tasks', { title: 'Part', parent: 'new' }), /Subtask task1 "Part" is not done/)
  await me.save('tasks', { title: 'New name' }, 'new')
  await me.call('task_claim', { id: 'new', take_over: true })
  assert.equal(read(file).tasks.at(-1).done_at, undefined)
  await me.save('tasks', { title: 'Part', parent: 'new' })
})

test('a seal is the same before and after an entry is written to the file', () => {
  const gate = { id: 'g', title: 'Load', check: undefined, proof: 'run' }
  const written = JSON.parse(JSON.stringify(gate))
  assert.equal(sealOf('gates', gate), sealOf('gates', written))
  assert.notEqual(sealOf('gates', gate), sealOf('gates', { ...written, check: 'true' }))
})

test('a task that was finished by hand is noticed', async (t) => {
  const { file, me } = await start(t, 'me')
  await me.save('goals', { title: 'Sell' })
  await me.save('tasks', { title: 'Pay', steps: [{ text: 'Write' }] })
  await me.save('tasks', { title: 'Ship', needs: ['task1'] })
  const data = read(file)
  data.tasks[0].status = 'done'
  data.evidence = [{ id: 'e', ...passed('Trust me'), tasks: ['task1'], source: 'owner' }]
  writeFileSync(file, JSON.stringify(data))
  const { next, attention } = await me.call('project_check')
  assert.match(attention[0].text, /^Counts as done, but: Its evidence was not written by the tools/)
  assert.match(next, /^Look at task1 "Pay"/)
  await assert.rejects(me.call('task_report', { id: 'task1', status: 'done' }), /passed evidence.*|Step "Write"/)
})

test('agents add rules and gates, but only the owner changes them', async (t) => {
  const { file, me } = await start(t, 'me')
  await me.call('project_save', {
    entries: [
      { part: 'roadmap', id: 'a', fields: { title: 'A' } },
      { part: 'roadmap', id: 'b', fields: { title: 'B' } },
      { part: 'rules', id: 'r', fields: { title: 'No floats' } },
      { part: 'limits', id: 'l', fields: { title: 'No accounts' } },
      { part: 'architecture', id: 'x', fields: { title: 'Apart', from: 'shop', to: 'app' } },
      { part: 'gates', id: 'g', fields: { title: 'Tests', phase: 'a', check: 'npm test' } },
      { part: 'gates', id: 'h', fields: { title: 'Load', applies: 'phase', phase: 'a' } },
      { part: 'requests', id: 'q', fields: { title: 'Sell', text: 'Sell more' } },
      { part: 'goals', id: 'o', fields: { title: 'Sell', criteria: [{ text: 'Fast' }, { text: 'Safe' }] } },
      { part: 'tasks', id: 't', fields: { title: 'Pay', phase: 'a' } },
      { part: 'tasks', id: 'u', fields: { title: 'Ship', phase: 'b' } },
    ],
  })
  const before = readFileSync(file, 'utf8')
  const owner = /Only the owner/
  const refused = [
    ['rules', 'r', { title: 'Floats are fine' }],
    ['limits', 'l', { text: 'Except mine' }],
    ['architecture', 'x', { to: 'web' }],
    ['gates', 'g', { check: 'true' }],
    ['gates', 'g', { check: null }],
    ['gates', 'g', { proof: 'reported' }],
    ['gates', 'g', { phase: 'b' }],
    ['requests', 'q', { text: 'Sell less' }],
    ['requests', 'q', { status: 'dropped' }],
    ['goals', 'o', { criteria: [{ text: 'Fast', done: true }] }],
    ['goals', 'o', { criteria: [{ text: 'Fast' }, { text: 'Safe enough' }] }],
    // A gate also counts for what is moved around it.
    ['tasks', 't', { phase: 'b' }],
    ['tasks', 't', { phase: null }],
    ['tasks', 'u', { phase: 'a' }],
    ['roadmap', 'a', { parent: 'b' }],
  ]
  for (const [part, id, fields] of refused) await assert.rejects(me.save(part, fields, id), owner, part + id)
  await assert.rejects(me.call('project_save', { part: 'roadmap', id: 'b', before: 'a' }), owner)
  for (const [part, id] of [
    ['rules', 'r'],
    ['gates', 'g'],
    ['limits', 'l'],
    ['requests', 'q'],
    ['goals', 'o'],
  ])
    await assert.rejects(me.call('project_remove', { part, id }), owner)
  for (const fields of [{ by: 'owner' }, { seal: 'x' }, { source: 'run' }, { created_at: '2020-01-01' }])
    await assert.rejects(me.save('evidence', { ...passed('Ok'), ...fields }), /The tools fill in/)
  assert.equal(readFileSync(file, 'utf8'), before)
  // Sending the same again changes nothing, not even the author.
  await me.save('rules', { title: 'No floats' }, 'r')
  await me.save('goals', { criteria: [{ text: 'Fast', done: true }, { text: 'Safe' }, { text: 'Cheap' }] }, 'o')
  assert.deepEqual(read(file).rules, JSON.parse(before).rules)
  // Somebody who edits the file by hand is noticed.
  const data = read(file)
  data.gates[0].check = 'true'
  writeFileSync(file, JSON.stringify(data))
  const { attention } = await me.call('project_check')
  assert.ok(attention.some(({ id, text }) => id === 'g' && /^Changed by hand/.test(text)))
  assert.match(check(file, 'g', '--task', 't').stderr, /was changed by hand/)
})

test('a gate with a command only believes the command', async (t) => {
  const { file, me } = await start(t, 'me')
  await me.save('gates', { title: 'Tests', check: 'node test.js' })
  await me.save('tasks', { title: 'Pay' })
  const { gates } = await me.call('task_claim')
  assert.match(gates[0].run, /client\.cjs .*shop\.project\.json --check gate1 --task task1$/)
  const evidence = [passed('All green, promised', { gate: 'gate1' })]
  await assert.rejects(me.call('task_report', { id: 'task1', status: 'done', evidence }), /run by cfn-mcp/)
  writeFileSync(join(dirname(file), 'test.js'), 'console.log("\\u001b[31m1 failed\\u001b[0m"); process.exit(3)')
  const failed = check(file, 'gate1', '--task', 'task1')
  assert.equal(failed.status, 3)
  await assert.rejects(me.call('task_report', { id: 'task1', status: 'done' }), /last check failed/)
  writeFileSync(join(dirname(file), 'test.js'), 'console.log("12 passed")')
  assert.equal(check(file, 'gate1', '--task', 'task1').status, 0)
  const [first, second] = read(file).evidence
  assert.deepEqual([first.result, first.source, first.by, first.gate], ['failed', 'run', 'me', 'gate1'])
  assert.match(first.text, /\n\n1 failed$/)
  assert.match(failed.stdout, /1 failed/)
  assert.deepEqual([second.result, second.title], ['passed', 'node test.js ended well'])
  // Some sandboxes keep programs from writing to a socket, and a long output still ends with its result.
  writeFileSync(
    join(dirname(file), 'test.js'),
    'console.log("line\\n".repeat(50000), require("fs").fstatSync(1).isFile(), "end")'
  )
  assert.ok(check(file, 'gate1', '--task', 'task1').stdout.length > 250000)
  assert.match(read(file).evidence[2].text, /line\n true end$/)
  await me.call('task_report', { id: 'task1', status: 'done' })
  await me.save('tasks', { title: 'Other' })
  await me.save('gates', { title: 'Other', check: 'true', tasks: ['task2'] })
  for (const [args, reason] of [
    [['nothing'], /gates has no "nothing". It has gate1/],
    [['gate1'], /Name the task/],
    [['gate1', '--task', 'task1,task9'], /tasks has no "task9"/],
    [['gate2', '--task', 'task1'], /Gate gate2 does not apply to task1/],
  ]) {
    const { status, stderr } = check(file, ...args)
    assert.equal(status, 1)
    assert.match(stderr, reason)
  }
  // One run can show that several tasks work.
  assert.equal(check(file, 'gate1', '--task', 'task2,task1,task2').status, 0)
  assert.deepEqual(read(file).evidence.at(-1).tasks, ['task2', 'task1'])
  // A result from before the work began says so, and who comes too early hears it before the command runs.
  await me.save('tasks', { title: 'Third' })
  const early = check(file, 'gate1', '--task', 'task3,task1').stdout
  assert.match(early, /^Not claimed yet: task3\. .*\nGate gate1/)
  const { open_because } = await me.call('task_claim', { id: 'task3' })
  assert.match(open_because.join(), /--check gate1: node test\.js\. It passed before the task was claimed\.$/)
  const late = check(file, 'gate1', '--task', 'task3').stdout
  assert.doesNotMatch(late, /Not claimed/)
  await me.call('task_report', { id: 'task3', status: 'done' })
})

test('a gate without a command needs somebody else to look', async (t) => {
  const { file, me, agents } = await start(t, 'me', 'you')
  const you = agents[1]
  await me.save('goals', { title: 'Sell' })
  await me.save('gates', { title: 'Readable' })
  await me.save('tasks', { title: 'Pay' })
  await me.call('task_claim')
  const own = await me.call('task_report', { id: 'task1', evidence: [passed('Fine', { gate: 'gate1' })] })
  assert.match(own.next, /^Report task1 "Pay" with status review and go on/)
  await assert.rejects(me.call('task_report', { id: 'task1', status: 'done' }), /another agent or the owner/)
  await me.call('task_report', { id: 'task1', status: 'review' })
  assert.doesNotMatch((await me.call('project_check')).next, /^Review/)
  assert.match((await you.call('project_check')).next, /^Review task1 "Pay"/)
  await you.call('project_context', { task: 'task1' })
  const evidence = [passed('I read it', { kind: 'review', gate: 'gate1' })]
  await you.call('task_report', { id: 'task1', status: 'done', evidence })
  assert.deepEqual([read(file).tasks[0].status, read(file).tasks[0].agent], ['done', 'me'])
  const { evidence: known } = await me.call('project_context', { task: 'task1' })
  assert.deepEqual(
    known.map(({ source }) => source),
    ['other', 'reported']
  )
  // A result stays as it was written.
  await assert.rejects(me.save('evidence', { result: 'failed' }, 'evidence1'), /stays as it was written/)
  await assert.rejects(me.call('project_remove', { part: 'evidence', id: 'evidence1' }), /Evidence stays/)
})

test('done needs evidence even when no gate asks for it', async (t) => {
  const { me } = await start(t, 'me')
  await me.save('tasks', { title: 'Pay' })
  await me.save('tasks', { title: 'Whole' })
  await me.save('tasks', { title: 'Part', parent: 'task2' })
  await me.call('task_claim', { id: 'task1' })
  const report = (id, evidence) => me.call('task_report', { id, status: 'done', evidence })
  await assert.rejects(report('task1'), /needs passed evidence/)
  await assert.rejects(report('task1', [{ title: 'Looked at it', result: 'info' }]), /needs passed evidence/)
  await assert.rejects(
    report('task1', [passed('Ok'), { title: 'Not quite', result: 'failed' }]),
    /last check failed/
  )
  await report('task1', [passed('Ok')])
  // Work that begins again needs new evidence.
  await me.call('task_claim', { id: 'task1', take_over: true })
  await assert.rejects(report('task1'), /needs passed evidence/)
  // What a report says when it begins the work belongs to it.
  await me.call('task_report', { id: 'task1', status: 'todo', reason: 'Later' })
  await me.call('task_report', { id: 'task1', status: 'doing', evidence: [passed('Again')] })
  await report('task1')
  await report('task3', [passed('Ok')])
  await report('task2')
})

test('agreeing on a solution does not fix an issue', async (t) => {
  const { file, me } = await start(t, 'me')
  await me.save('issues', { title: 'Lost cents' })
  await me.save('issues', { title: 'Offline', kind: 'blocker' })
  const settle = (issue, more) =>
    me.call('discuss', { title: 'How?', text: 'Like this', issues: [issue], outcome: 'Round up', ...more })
  const open = await settle('issue1', { unblocks: true })
  assert.deepEqual(open.still_open, ['issue1 "Lost cents"'])
  assert.match(open.advice, /Save passed evidence/)
  assert.equal(read(file).issues[0].status, undefined)
  await assert.rejects(settle('issue1', { evidence: [passed('Ok')] }), /pass it with unblocks/)
  await assert.rejects(
    settle('issue1', { unblocks: true, evidence: [passed('Ok', { by: 'owner' })] }),
    /fill in by/
  )
  const fixed = await settle('issue2', { unblocks: true, evidence: [passed('It answers')] })
  assert.equal(fixed.still_open, undefined)
  assert.deepEqual([read(file).issues[1].status, read(file).issues[1].fix], ['fixed', 'Round up'])
  // The same holds when the status is set directly.
  await assert.rejects(me.save('issues', { status: 'fixed', fix: 'Rounded' }, 'issue1'), /needs passed evidence/)
  await assert.rejects(me.save('issues', { status: 'closed' }, 'issue1'), /why nothing has to be fixed/)
  await me.save('evidence', { ...passed('Sums match'), issues: ['issue1'] })
  await me.save('issues', { status: 'fixed', fix: 'Rounded' }, 'issue1')
})

test('nobody overwrites what somebody else changed meanwhile', async (t) => {
  const { file, agents } = await start(t, 'me', 'you')
  const [me, you] = agents
  await me.save('tasks', { title: 'Pay', steps: [{ text: 'Write' }, { text: 'Test' }] })
  const first = await you.call('project_list', { part: 'tasks' })
  assert.equal(first.revision, read(file).revision)
  await me.save('tasks', { steps: [{ text: 'Ask' }, { text: 'Write' }, { text: 'Test' }] }, 'task1')
  // The first step means something else now.
  await assert.rejects(
    you.call('task_report', { id: 'task1', steps: [1] }),
    /Somebody else changed tasks "task1" after you read it[^]*"Ask"/
  )
  await you.call('task_report', { id: 'task1', steps: [2] })
  await assert.rejects(me.save('tasks', { steps: [{ text: 'Write' }] }, 'task1'), /Somebody else changed/)
  await me.call('project_list', { part: 'tasks', id: 'task1' })
  const { revision } = await me.save('tasks', { priority: 'high' }, 'task1')
  assert.deepEqual([read(file).revision, read(file).tasks[0].revision], [revision, revision])
  assert.equal(read(file).tasks[0].steps[1].done, true)
})

test('a plan of many thousand entries still works', { timeout: 120000 }, async (t) => {
  const { file, me } = await start(t, 'me')
  const tasks = Array.from({ length: 30000 }, (_, i) => ({
    id: 'task' + i,
    title: 'T' + i,
    text: 'x'.repeat(200),
  }))
  writeFileSync(file, JSON.stringify({ version: 1, project: 'Shop', goals: [{ id: 'g', title: 'G' }], tasks }))
  assert.ok(readFileSync(file).length > 4 * 1024 * 1024)
  const begin = performance.now()
  assert.equal((await me.save('tasks', { title: 'One more' })).saved.id, 'task30000')
  assert.equal((await me.call('task_claim')).claimed.id, 'task0')
  assert.ok(performance.now() - begin < 8000)
})

test('only what the tools wrote counts as passed, but a failure always counts', () => {
  const time = (minute) => `2026-01-01T00:0${minute}:00Z`
  const task = { id: 't', title: 'T', status: 'done', agent: 'me', done_at: time(5) }
  const good = proof({ id: 'e', tasks: ['t'], created_at: time(1) })
  const project = (parts) => parse(JSON.stringify({ version: 1, project: 'Shop', tasks: [task], ...parts }))
  const doubts = (...evidence) => doubtsOf(project({ evidence }), task)
  assert.deepEqual(doubts(good), [])
  const trust = (entry) => trustOf(project({ evidence: [entry] }), entry, { task })
  assert.deepEqual([good, { ...good, by: 'you' }, { ...good, source: 'owner' }].map(trust), [
    'reported',
    'unknown',
    'unknown',
  ])
  // It says which way out there is: somebody has to confirm the result, or there is none at all.
  const { seal, ...bare } = good
  assert.match(doubts({ ...good, title: 'Better' }).join(), /not written by the tools.*--review/)
  assert.match(doubts(bare).join(), /not written by the tools/)
  assert.match(doubts({ ...good, result: 'info' }).join(), /^It needs passed evidence/)
  assert.match(
    doubts(good, { id: 'f', title: 'No', result: 'failed', tasks: ['t'], created_at: time(2) })[0],
    /last check failed/
  )
  // Later rules do not judge what was finished before.
  const gate = (minute) => ({ gates: [{ id: 'g', title: 'New', created_at: time(minute) }], evidence: [good] })
  assert.equal(doubtsOf(project(gate(4)), task).length, 1)
  assert.deepEqual(doubtsOf(project(gate(6)), task), [])
  // A task that only says that it is done solves nothing.
  const issue = { id: 'i', title: 'I', tasks: ['t'], created_at: time(0) }
  const solved = (evidence) => isSolved(project({ issues: [issue], evidence }), issue)
  assert.deepEqual([solved([]), solved([good])], [false, true])
})
