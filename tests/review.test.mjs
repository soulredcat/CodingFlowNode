import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { review, waiting } from '../desktop/bridge/project/review.mjs'
import { Store } from '../desktop/bridge/project/store.mjs'
import { agent, folder } from './agent.mjs'

const setup = async (t) => {
  const file = join(folder(t), 'shop.project.json')
  const store = new Store(file)
  // The owner types these answers, one for each question.
  const decide = async (...answers) => {
    const said = []
    await review(
      store,
      async (question) => (said.push(question), answers.shift() ?? ''),
      (text) => said.push(text)
    )
    return said.join('\n')
  }
  return {
    file,
    store,
    decide,
    me: await agent(t, file, 'me'),
    read: () => JSON.parse(readFileSync(file, 'utf8')),
  }
}
const proposal = (part, entry, more) => ({ title: 'Change it', text: 'Because', part, entry, ...more })

test('the owner accepts or declines what agents propose', async (t) => {
  const { me, read, decide } = await setup(t)
  await me.call('project_save', {
    entries: [
      { part: 'roadmap', id: 'a', fields: { title: 'A' } },
      { part: 'roadmap', id: 'b', fields: { title: 'B' } },
      { part: 'gates', id: 'g', fields: { title: 'Tests', check: 'npm test' } },
      { part: 'gates', id: 'h', fields: { title: 'Load', applies: 'phase', phase: 'a' } },
      { part: 'rules', id: 'r', fields: { title: 'No floats' } },
      { part: 'tasks', id: 't', fields: { title: 'Ship', phase: 'b' } },
    ],
  })
  for (const [fields, reason] of [
    [proposal('gates', 'x', { removes: true }), /gates has no "x"/],
    [proposal('gates', 'g'), /Pass change/],
    [proposal('gates', 'g', { change: { chek: 'x' } }), /chek is unknown/],
    [proposal('gates', 'g', { change: { by: 'owner' } }), /fill in by/],
    [proposal('gates', 'g', { change: { check: 'x' }, status: 'accepted' }), /Only the owner decides/],
    [proposal('tasks', 't', { change: { status: 'done' } }), /with the tools for it/],
    [{ ...proposal('gates', 'g', { removes: true }), text: undefined }, /Say in text why/],
  ])
    await assert.rejects(me.save('proposals', fields), reason)
  await me.save('proposals', proposal('gates', 'g', { change: { check: 'npm run all' } }))
  await me.save('proposals', proposal('rules', 'r', { removes: true }))
  await me.save('proposals', proposal('roadmap', 'b', { before: 'a' }))
  await assert.rejects(me.save('proposals', { status: 'accepted' }, 'proposal1'), /stays as it is/)
  assert.ok((await me.call('project_check')).attention.some(({ text }) => text === 'Waits for the owner'))
  const said = await decide('y', 'n', 'We need it', 'yes')
  assert.match(said, /now: npm test\n {4}new: npm run all/)
  assert.match(said, /Moves it before roadmap a "A"/)
  assert.match(said, /3 of 3 decided/)
  const { gates, rules, roadmap, proposals } = read()
  assert.deepEqual([gates[0].check, gates[0].by, rules.length], ['npm run all', 'owner', 1])
  assert.deepEqual(
    roadmap.map(({ id }) => id),
    ['b', 'a']
  )
  assert.deepEqual(
    proposals.map(({ status }) => status),
    ['accepted', 'declined', 'accepted']
  )
  assert.equal(proposals[1].answer, 'We need it')
  // What was decided stays, and what waits can be taken back by its author.
  await assert.rejects(me.call('project_remove', { part: 'proposals', id: 'proposal1' }), /Only its author/)
  await me.save('proposals', proposal('rules', 'r', { removes: true }))
  await me.call('project_remove', { part: 'proposals', id: 'proposal4' })
  assert.equal(await decide(), 'Nothing waits for you.')
})

test('the owner lets a gate pass that nobody else can judge', async (t) => {
  const { me, read, decide } = await setup(t)
  await me.save('roadmap', { title: 'A' })
  await me.save('goals', { title: 'Sell' })
  await me.save('gates', { title: 'I like it', proof: 'owner' })
  await me.save('gates', { title: 'Ready to sell', applies: 'phase' })
  // A command proves itself, so nobody is asked about it.
  await me.save('gates', { title: 'Quick', check: 'npm run bench', applies: 'phase' })
  await me.save('tasks', { title: 'Look', phase: 'phase1' })
  await me.call('task_claim')
  const evidence = [{ title: 'Pretty', result: 'passed', gate: 'gate1' }]
  const { next } = await me.call('task_report', { id: 'task1', evidence })
  assert.match(next, /only the owner can confirm it/)
  const wait = await me.call('task_report', { id: 'task1', status: 'review' })
  assert.match(wait.next, /^Nothing can start before the owner has decided about task1 "Look"/)
  await assert.rejects(me.call('task_report', { id: 'task1', status: 'done' }), /the word of the owner/)
  await decide('n', 'Too loud')
  assert.equal(read().evidence[1].text, 'Too loud')
  await assert.rejects(me.call('task_report', { id: 'task1', status: 'done' }), /last check failed|owner/)
  await decide('y')
  await me.call('task_report', { id: 'task1', status: 'done' })
  assert.match(await decide('y'), /Gate gate2 "Ready to sell" waits for roadmap phase1 "A"[^]*1 of 1 decided/)
  assert.match((await me.call('project_check')).next, /^Get gate3 "Quick"/)
  assert.deepEqual(
    read().evidence.map(({ source = 'reported' }) => source),
    ['reported', 'owner', 'owner', 'owner']
  )
})

test('the owner confirms or removes what was written by hand', async (t) => {
  const { me, file, store, read, decide } = await setup(t)
  await me.save('rules', { title: 'No floats' })
  await me.save('gates', { title: 'Tests' })
  const data = read()
  data.rules[0].title = 'Floats \u001b[2J are fine'
  data.gates[0].title = 'Nothing'
  data.evidence = [{ id: 'e', title: 'Ok', result: 'passed' }]
  writeFileSync(file, JSON.stringify(data))
  assert.equal(waiting(store.read()).length, 3)
  const said = await decide('y', 'n', '', '')
  // Nothing in the file moves the cursor or hides a line.
  assert.ok(!said.includes('\u001b') && !said.includes('[2J'))
  assert.deepEqual(
    waiting(store.read()).map(({ key }) => key),
    ['evidence e']
  )
  assert.deepEqual([read().rules[0].by, read().gates.length], ['owner', 0])
  // Something that changes while the owner reads is not decided.
  await review(
    store,
    async (question) => {
      if (question.startsWith('Is it')) store.change((data) => void (data.evidence[0].title = 'Other'))
      return 'y'
    },
    () => {}
  )
  assert.equal(read().evidence[0].source, undefined)
})

test('agents cannot decide for the owner', async (t) => {
  const { me, file } = await setup(t)
  await me.save('rules', { title: 'No floats' })
  const run = (...args) =>
    spawnSync(process.execPath, ['desktop/bridge/client.cjs', ...args], { encoding: 'utf8', input: 'y\ny\n' })
  const { status, stderr } = run(file, '--review')
  assert.equal(status, 1)
  assert.match(stderr, /Only the owner decides here, in a terminal/)
  assert.match(run('--review').stderr, /Name the map or the project file first/)
  const owner = await agent(t, file, 'Owner')
  assert.equal((await owner.call('project_start')).you, 'owner-agent')
})
