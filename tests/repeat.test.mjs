import { test } from 'node:test'
import assert from 'node:assert/strict'
import { agent, setup } from './agent.mjs'

const passed = [{ title: 'Ok', kind: 'test', result: 'passed' }]

test('the same work is written down once', async (t) => {
  const { file, me, read } = await setup(t)
  const you = await agent(t, file, 'you')
  await me.save('tasks', { title: 'Charge a card only once' })
  await assert.rejects(
    you.save('tasks', { title: 'charge a card, only ONCE!' }),
    /tasks already has task1 "Charge a card only once" \(todo\)\. Add to that one/
  )
  // The same step in another place is other work, and similar work is only named.
  await you.save('tasks', { title: 'Charge a card only once', parent: 'task1' })
  const { similar } = await you.save('tasks', { title: 'Charge a gift card only once' })
  assert.deepEqual(
    similar.map(({ to, id, status }) => [to, id, status]),
    [
      ['task3', 'task1', 'todo'],
      ['task3', 'task2', 'todo'],
    ]
  )
  assert.equal((await you.save('tasks', { title: 'Print a label' })).similar, undefined)
  const far = 'Print a card with the words only once a year for the best customers of a shop'
  assert.equal((await you.save('tasks', { title: far })).similar, undefined)
  await me.save('roadmap', { title: 'Later' }, 'p')
  await me.save('tasks', { title: 'Print a label', phase: 'p' })
  // Also within one plan, and in every language.
  const twice = ['Kartu ditagih dua kali', 'kartu ditagih dua kali'].map((title) => ({
    part: 'issues',
    fields: { title },
  }))
  await assert.rejects(me.call('project_save', { entries: twice }), /issues already has issue1/)
  for (const title of ['二重請求', 'Ошибка оплаты']) {
    await me.save('memory', { title })
    await assert.rejects(you.save('memory', { title: title + '.' }), /memory already has/)
  }
  // An entry that is changed is not a twin of itself.
  await me.save('tasks', { title: 'Charge a card only once', priority: 'high' }, 'task1')
  // What was solved can come back.
  await me.save('issues', { title: 'Login fails' }, 'i')
  await me.save('issues', { status: 'closed', fix: 'A typo in the test' }, 'i')
  const again = await me.save('issues', { title: 'Login fails' })
  assert.deepEqual(again.similar, [{ to: again.saved.id, id: 'i', title: 'Login fails', status: 'closed' }])
  await you.end()
  assert.deepEqual(read().sessions.find(({ agent }) => agent === 'you').stopped, { duplicate: 3 })
})

test('general entries are only sent once, and rules every time', async (t) => {
  const { me } = await setup(t)
  await me.call('project_save', {
    entries: [
      { part: 'goals', id: 'g', fields: { title: 'Sell' } },
      { part: 'roadmap', id: 'p', fields: { title: 'Open', goal: 'g' } },
      { part: 'info', id: 'i', fields: { title: 'npm test' } },
      { part: 'limits', id: 'l', fields: { title: 'No accounts' } },
      { part: 'memory', id: 'm', fields: { title: 'The bank sleeps on Sunday' } },
      { part: 'rules', id: 'r', fields: { title: 'Whole cents' } },
      ...['a', 'b', 'c'].map((id) => ({ part: 'tasks', id, fields: { title: 'Task ' + id, phase: 'p' } })),
    ],
  })
  const claim = async (id) => {
    const answer = await me.call('task_claim', { id })
    await me.call('task_report', { id, status: 'done', evidence: passed })
    const { info, limits, goals, general_memory, rules, already_given } = answer
    return [
      [info, limits, goals, general_memory].map((list) => list?.length ?? 0).join(''),
      rules.length,
      already_given,
    ]
  }
  assert.deepEqual(await claim('a'), ['1111', 1, undefined])
  await me.save('info', { title: 'npm run test' }, 'i')
  // Only what changed comes again.
  assert.deepEqual(await claim('b'), ['1000', 1, { limits: 1, goals: 1, general_memory: 1 }])
  // Who asks, or starts again, gets all of it.
  const all = await me.call('project_context', { task: 'c' })
  assert.deepEqual([all.info.length, all.general_memory.length, all.already_given], [1, 1, undefined])
  const start = await me.call('project_start')
  assert.deepEqual([start.info.length, start.limits.length], [1, 1])
  assert.deepEqual(await claim('c'), ['0001', 1, { info: 1, limits: 1, goals: 1 }])
})

test('a session that breaks off still leaves its open tasks', async (t) => {
  const { file, me, read } = await setup(t)
  await me.call('project_save', {
    entries: ['a', 'b'].map((id) => ({ part: 'tasks', id, fields: { title: 'Task ' + id } })),
  })
  const you = await agent(t, file, 'you')
  await you.call('task_claim', { id: 'a' })
  await you.call('task_report', { id: 'a', status: 'done', evidence: passed })
  await you.call('task_claim', { id: 'b' })
  await you.end()
  // Nothing is left of what somebody finished, and who still works has not broken off.
  const [ready, busy] = [await agent(t, file, 'ready'), await agent(t, file, 'busy')]
  await me.call('project_save', {
    entries: ['c', 'd'].map((id) => ({ part: 'tasks', id, fields: { title: 'Task ' + id } })),
  })
  await ready.call('task_claim', { id: 'c' })
  await ready.call('task_report', { id: 'c', status: 'done', evidence: passed })
  await ready.end()
  await busy.call('task_claim', { id: 'd' })
  const { last_sessions } = await me.call('project_start')
  assert.deepEqual(
    last_sessions.map(({ agent, tasks, text }) => [agent, tasks, text]),
    [['you', ['b'], 'It broke off without a summary. These tasks are still open.']]
  )
  // The numbers are for the owner and cost an agent nothing.
  const session = read().sessions.find(({ agent }) => agent === 'you')
  assert.equal(session.answers, 3)
  assert.ok(session.size > 200)
  assert.deepEqual([last_sessions[0].size, last_sessions[0].answers], [undefined, undefined])
  // Who only tried something that was refused is counted as well.
  const late = await agent(t, file, 'late')
  await late.call('project_start')
  await assert.rejects(late.save('tasks', { title: 'Task a' }), /already has a/)
  await late.end()
  assert.deepEqual(read().sessions.find(({ agent }) => agent === 'late')?.stopped, { duplicate: 1 })
})
