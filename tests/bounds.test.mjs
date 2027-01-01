import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { charter, charterText, helper } from '../desktop/bridge/project/charter.mjs'
import { sealOf } from '../desktop/bridge/project/seal.mjs'
import { setup } from './agent.mjs'

const passed = [{ title: 'Ok', kind: 'test', result: 'passed' }]
const plan = (rules, tasks) => ({
  entries: [
    { part: 'goals', id: 'goal', fields: { title: 'Sell' } },
    ...rules.map(([id, level, title, ...nodes]) => ({
      part: 'rules',
      id,
      fields: { title, level, ...(nodes.length && { nodes }) },
    })),
    ...tasks.map(([id, ...nodes]) => ({ part: 'tasks', id, fields: { title: 'Work on ' + id, nodes } })),
  ],
})

test('every agent gets the fixed rules, and nothing in the file changes them', async (t) => {
  const { file, me, read } = await setup(t)
  for (const list of [charter, ...Object.values(charter)]) assert.ok(Object.isFrozen(list))
  await me.call(
    'project_save',
    plan([['r', 'never', 'Touch the ledger, because the audit reads it', 'api/ledger']], [])
  )
  const data = { ...read(), fixed_rules: { absolute: [], never: [] }, charter: { may: ['Everything'] } }
  writeFileSync(file, JSON.stringify(data))
  const { fixed_rules, rules } = await me.call('project_start')
  assert.deepEqual(fixed_rules, {
    absolute: charter.absolute,
    you_may: charter.may,
    ask_the_owner_first: charter.ask,
    never: charter.never,
  })
  assert.deepEqual(rules, [
    { id: 'r', title: 'Touch the ledger, because the audit reads it', level: 'never', nodes: ['api/ledger'] },
  ])
  // What belongs to this project comes first, and no rule ends in the middle.
  const { stdout } = spawnSync(process.execPath, ['desktop/bridge/client.cjs', file, '--brief'], {
    encoding: 'utf8',
  })
  const [absolute, , never, ask] = stdout.split('\n')
  assert.equal(absolute, 'Absolute: ' + helper)
  assert.ok(
    never.startsWith(`Never: Touch the ledger, because the audit reads it (api/ledger); ${charter.never[0]}; `)
  )
  assert.ok(never.endsWith(`; ${charter.never[2]}; and ${charter.never.length - 3} more`))
  assert.ok(ask.startsWith('Ask the owner first: ' + charter.ask[0]))
  // However long the limits are, the goals and the next step still fit.
  const long = 'x'.repeat(160)
  await me.save('project', { summary: long + long })
  for (const [at, level] of ['never', 'ask', 'never', 'ask'].entries())
    await me.save('rules', { title: long + at, level })
  const brief = spawnSync(process.execPath, ['desktop/bridge/client.cjs', file, '--brief'], { encoding: 'utf8' })
  assert.match(brief.stdout, /\nGoals: Sell\n(?:.*\n)*Next: /)
  for (const rule of Object.values(charter).flat()) assert.ok(charterText().includes('\n- ' + rule))
})

test('no agent works in an area that is closed', async (t) => {
  const { me } = await setup(t)
  const rules = [
    ['closed', 'never', 'Touch the ledger', 'api/ledger'],
    ['style', 'must', 'Write whole cents', 'api'],
  ]
  await me.call(
    'project_save',
    plan(rules, [
      ['inside', 'api/ledger/book.ts::post'],
      ['beside', 'api/ledger-old'],
      ['around', 'api'],
    ])
  )
  const refusal = /Rule closed "Touch the ledger" closes api\/ledger\/book\.ts::post to agents/
  await assert.rejects(me.call('task_claim', { id: 'inside' }), refusal)
  await assert.rejects(me.call('task_report', { id: 'inside', status: 'done', evidence: passed }), refusal)
  await assert.rejects(
    me.save('tasks', { title: 'Did it', status: 'done', nodes: ['api/ledger'] }),
    /closes api\/ledger to agents/
  )
  // A subtask that does not say where it works does not get around the limit.
  await me.save('tasks', { title: 'Part', parent: 'inside' }, 'part')
  await assert.rejects(me.call('task_claim', { id: 'part' }), refusal)
  await me.call('project_remove', { part: 'tasks', id: 'part' })
  // It is not offered either, and somebody has to look at the plan.
  assert.equal((await me.call('task_claim')).claimed.id, 'beside')
  const { attention } = await me.call('project_check')
  assert.deepEqual(
    attention.map(({ id }) => id),
    ['inside']
  )
  // Work next to the area may go on, but it is told where the limit is. The strictest rule comes first.
  const { rules: told } = await me.call('task_claim', { id: 'around' })
  assert.deepEqual(
    told.map(({ id }) => id),
    ['closed', 'style']
  )
  // Work that moves into the area cannot be finished there.
  await me.save('tasks', { nodes: ['api/ledger'] }, 'around')
  assert.match((await me.call('project_check')).attention.map(({ text }) => text).join(), /closes api\/ledger to/)
  await assert.rejects(me.call('task_report', { id: 'around', status: 'done', evidence: passed }), /closes api/)
})

test('an area to ask about opens for one task, and only by the word of the owner', async (t) => {
  const { file, me, read, decide } = await setup(t)
  await me.call(
    'project_save',
    plan(
      [
        ['pay', 'ask', 'Change payments', 'api/pay'],
        ['deploy', 'ask', 'Deploy'],
      ],
      [
        ['one', 'api/pay/card'],
        ['two', 'api/pay'],
      ]
    )
  )
  // A rule without an area is only told, because no task shows whether it is about that.
  await me.save('tasks', { title: 'Free' }, 'free')
  await me.call('task_claim', { id: 'free' })
  await me.call('task_report', { id: 'free', status: 'done', evidence: passed })
  assert.match(
    (await me.call('project_check')).next,
    /^Nothing can start now\. Rule pay "Change payments" needs the word/
  )
  const error = await me.call('task_claim', { id: 'one' }).catch((error) => error)
  // The refusal holds the call that asks for it.
  const ask = JSON.parse(error.message.match(/\{"part".*\}\}/)[0])
  const why = { ...ask.fields, title: 'Round the fee', text: 'The fee is wrong by a cent.' }
  for (const [fields, reason] of [
    [{ ...why, rule: 'nope' }, /level ask, but "nope" is none/],
    [{ ...why, entry: 'nope' }, /tasks has no "nope"/],
    [{ ...why, change: { title: 'X' } }, /asks for one task/],
    [{ ...why, part: 'rules', entry: 'pay' }, /asks for one task/],
    [{ ...why, status: 'accepted' }, /Only the owner decides/],
  ])
    await assert.rejects(me.call('project_save', { ...ask, fields }), reason)
  await me.call('project_save', { ...ask, fields: why })
  const waits = /waits for the answer of the owner to proposal1 "Round the fee"/
  await assert.rejects(me.call('task_claim', { id: 'one' }), waits)
  // An answer that somebody writes into the file by hand is none.
  const data = read()
  data.proposals[0].status = 'accepted'
  writeFileSync(file, JSON.stringify(data))
  await assert.rejects(me.call('task_claim', { id: 'one' }), /needs the word of the owner for api\/pay\/card/)
  delete data.proposals[0].seal
  writeFileSync(file, JSON.stringify(data))
  await assert.rejects(me.call('task_claim', { id: 'one' }), /needs the word of the owner/)
  data.proposals = []
  writeFileSync(file, JSON.stringify(data))

  await me.call('project_save', { ...ask, fields: why })
  const said = await decide('n', 'Not before the audit')
  assert.match(
    said,
    /For tasks one "Work on one"[^]*why: The fee is wrong by a cent\.[^]*Opens the area of rules pay "Change payments" for this task\n {2}area: api\/pay\n/
  )
  await assert.rejects(
    me.call('task_claim', { id: 'one' }),
    /declined proposal1 "Round the fee": Not before the audit/
  )
  await me.call('project_save', { ...ask, fields: why })
  await decide('y')
  await me.call('task_claim', { id: 'one' })
  await me.call('task_report', { id: 'one', status: 'done', evidence: passed })
  await assert.rejects(me.call('task_claim', { id: 'two' }), /needs the word of the owner for api\/pay\./)
})

test('only the owner allows something or changes a rule', async (t) => {
  const { file, me, read, decide } = await setup(t)
  await me.call(
    'project_save',
    plan(
      [
        ['free', 'may', 'Deploy to staging'],
        ['closed', 'never', 'Touch the ledger'],
      ],
      [['one']]
    )
  )
  const granted = async () => {
    const { rules } = await me.call('project_start')
    return rules.find(({ id }) => id === 'free')?.waits_for_owner !== true
  }
  assert.equal(await granted(), false)
  assert.match((await me.call('project_check')).attention[0].text, /The owner has to confirm it/)
  // Neither the name of the owner nor an entry without a seal is their word.
  const data = read()
  const forge = async (fields) => {
    Object.assign(data.rules[0], fields)
    writeFileSync(file, JSON.stringify(data))
    return granted()
  }
  assert.equal(await forge({ by: 'owner', seal: undefined }), false)
  const said = await decide('y')
  assert.match(said, /rules free "Deploy to staging" allows something, by owner/)
  assert.equal(await granted(), true)
  assert.equal(await decide(), 'Nothing waits for you.')

  await assert.rejects(me.save('rules', { level: 'should' }, 'closed'), /Only the owner changes this/)
  await assert.rejects(me.call('project_remove', { part: 'rules', id: 'closed' }), /Only the owner removes this/)
  // Somebody who loosens a rule by hand stops all work until the owner has seen it.
  const loose = read()
  loose.rules[1].level = 'should'
  writeFileSync(file, JSON.stringify(loose))
  await assert.rejects(me.call('task_claim'), /Rule closed "Touch the ledger" was changed by hand/)
  assert.match((await me.call('project_check')).next, /was changed by hand\. The owner has to confirm it/)
  loose.rules[1].level = 'never'
  assert.equal(sealOf('rules', loose.rules[1]), loose.rules[1].seal)
  writeFileSync(file, JSON.stringify(loose))
  assert.equal((await me.call('task_claim')).claimed.id, 'one')
  // A permission that the owner declines goes away.
  await me.save('rules', { title: 'Skip the tests', level: 'may' })
  await decide('n')
  assert.deepEqual(
    read().rules.map(({ id }) => id),
    ['free', 'closed']
  )
})
