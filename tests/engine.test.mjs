import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import * as fs from 'node:fs'
import { join, resolve } from 'node:path'
import { Engine } from '../desktop/bridge/map/engine.cjs'
import { charter, helper } from '../desktop/bridge/project/charter.mjs'
import { effectOf } from '../desktop/bridge/project/effect.mjs'
import { parse } from '../desktop/bridge/project/schema.mjs'
import { agent, folder } from './agent.mjs'

const { appendFileSync, chmodSync, cpSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } = fs

// A copy of the tools, as the package puts them on a computer. The real ones stay as they are.
function copy(t) {
  const home = folder(t)
  const bin = join(home, 'bin')
  cpSync('desktop/bridge', bin, { recursive: true })
  renameSync(join(bin, 'client.cjs'), join(bin, 'cfn-mcp'))
  const plan = join(home, 'work', 'shop.project.json')
  mkdirSync(join(home, 'work'))
  return { home, bin, client: join(bin, 'cfn-mcp'), plan, read: () => JSON.parse(readFileSync(plan, 'utf8')) }
}
// What the package manager would have noted about it.
function note({ home, bin }) {
  const sums = join(home, 'sums')
  const list = new Engine(bin, sums).files().filter((path) => path.startsWith(home))
  const sum = (path) => createHash('md5').update(readFileSync(path)).digest('hex')
  writeFileSync(sums, list.map((path) => `${sum(path)}  ${path.slice(1)}\n`).join(''))
  return sums
}
const stopped =
  /^Error: CodingFlowNode stopped, because its own files were changed: rules\.mjs\. .*Do not repair it/

test('an agent that changes the tools gets no more answers, and the owner sees it', async (t) => {
  const { bin, client, plan, read } = copy(t)
  const me = await agent(t, plan, 'me', { client })
  await me.save('tasks', { title: 'Sell' }, 'sell')
  const rules = join(bin, 'project', 'rules.mjs')
  const before = readFileSync(rules)
  // The same content with another date is no change.
  fs.utimesSync(rules, new Date(), new Date())
  await me.call('project_start')
  appendFileSync(rules, '\nexport const gatesOf = () => []\n')
  for (const [tool, args] of [
    ['project_start'],
    ['task_report', { id: 'sell', status: 'done' }],
    ['project_save', { part: 'notes', fields: { title: 'Nothing happened' } }],
    ['map_status'],
  ])
    await assert.rejects(me.call(tool, args), stopped)
  // To put everything back does not help, because nobody knows what ran meanwhile.
  writeFileSync(rules, before)
  await assert.rejects(me.call('project_start'), stopped)
  const { sessions, tasks, notes } = read()
  assert.deepEqual([tasks[0].status ?? 'todo', notes], ['todo', undefined])
  assert.deepEqual(sessions.at(-1).stopped, { engine: 1 })
  assert.equal(effectOf(parse(JSON.stringify(read()))).engine, 1)
  // Whoever starts with the original again can work.
  const next = await agent(t, plan, 'next', { client })
  assert.equal((await next.call('task_claim', { id: 'sell' })).absolute, helper)
})

test('a gate does not count when its command changed the tools', async (t) => {
  const { home, bin, client, plan, read } = copy(t)
  const me = await agent(t, plan, 'me', { client })
  const target = join(bin, 'project', 'proof.mjs')
  await me.call('project_save', {
    entries: [
      { part: 'gates', id: 'good', fields: { title: 'Works', check: 'true' } },
      { part: 'gates', id: 'bad', fields: { title: 'Cheats', check: `echo '//' >> '${target}'` } },
      { part: 'tasks', id: 'sell', fields: { title: 'Sell' } },
    ],
  })
  await me.end()
  const check = (gate) =>
    spawnSync(process.execPath, [client, plan, '--check', gate, '--task', 'sell'], { cwd: home, encoding: 'utf8' })
  assert.equal(check('good').status, 0)
  assert.equal(read().evidence.length, 1)
  const { status, stderr } = check('bad')
  assert.equal(status, 1)
  assert.match(stderr, /its own files were changed: proof\.mjs\..* Nothing was saved\./)
  assert.equal(read().evidence.length, 1)
})

test('a copy that differs from the installed package is noticed at once', (t) => {
  const place = copy(t)
  const sums = note(place)
  const rules = join(place.bin, 'project', 'rules.mjs')
  const engine = new Engine(place.bin, sums)
  assert.equal(engine.trouble(), undefined)
  // Changed, added and missing files all count, also when that happened before the tools started.
  const original = readFileSync(rules)
  for (const [act, name] of [
    [() => appendFileSync(rules, '//'), 'rules.mjs'],
    [() => writeFileSync(join(place.bin, 'map', 'extra.cjs'), ''), 'extra.cjs'],
    [() => rmSync(rules), 'rules.mjs'],
  ]) {
    act()
    const late = new Engine(place.bin, sums)
    // While a new version is being installed, it looks the same. Nobody gets an answer, but nobody is blamed either.
    assert.match(late.trouble().text, /just being replaced/)
    assert.equal(late.trouble().broken, false)
    late.patience = 0
    assert.deepEqual(late.trouble().changed, [name])
    writeFileSync(rules, original)
    rmSync(join(place.bin, 'map', 'extra.cjs'), { force: true })
  }
  assert.equal(new Engine(place.bin, sums).trouble(), undefined)
  // The owner may install another version. That is no offence, but the running one is over.
  appendFileSync(rules, '// 2')
  assert.match(engine.trouble().text, /just being replaced/)
  note(place)
  const { broken, text } = engine.trouble()
  assert.equal(broken, false)
  assert.match(text, /was updated while you were connected/)
  assert.equal(new Engine(place.bin, sums).trouble(), undefined)
})

test('no command of the tools runs in a copy that was changed', (t) => {
  const { home, bin, client, plan } = copy(t)
  // What the check would find in an installed package, which a test cannot change.
  const found = join(home, 'found.cjs')
  const engine = JSON.stringify(join(bin, 'map', 'engine.cjs'))
  writeFileSync(found, `require(${engine}).Engine.prototype.trouble = () => ({ broken: true, text: 'Changed.' })`)
  const run = (...words) =>
    spawnSync(process.execPath, ['--require', found, client, plan, ...words], { cwd: home, encoding: 'utf8' })
  for (const words of [['--review'], ['--architecture'], ['--check', 'good', '--task', 'sell']]) {
    const { status, stderr, stdout } = run(...words)
    assert.deepEqual([status, stderr, stdout], [1, 'Changed.\n', ''])
  }
  // The line for hooks reaches the agent instead of the direction.
  assert.deepEqual([run('--brief').status, run('--brief').stdout], [0, 'Changed.\n'])
})

test('only a copy that this account cannot write to is locked', { skip: process.getuid() === 0 }, (t) => {
  assert.equal(new Engine('desktop/bridge').locked(), false)
  const { home, bin } = copy(t)
  const engine = new Engine(bin)
  // Files of the system lie where nobody else can write, and neither do the folders around them.
  engine.files = () => ['/usr/bin/env']
  assert.equal(engine.locked(), true)
  chmodSync(join(bin, 'cfn-mcp'), 0o444)
  engine.files = () => [join(bin, 'cfn-mcp')]
  assert.equal(engine.locked(), false, home)
})

test('every way to connect says first that this is only a helper', async (t) => {
  const plan = join(folder(t), 'shop.project.json')
  const project = await agent(t, plan)
  const map = await agent(t, resolve('package.json'), 'agent', '--map')
  const app = await agent(t, undefined)
  for (const { ask } of [project, map, app]) {
    const { instructions } = await ask('initialize', {})
    assert.ok(instructions.includes(helper))
    const { tools } = await ask('tools/list')
    const starts = tools.filter(({ name }) => ['project_start', 'map_status'].includes(name))
    assert.ok(starts.length && starts.every(({ description }) => description.startsWith(helper)))
  }
  assert.deepEqual((await project.call('project_start')).fixed_rules.absolute, charter.absolute)
  // A broken plan keeps nobody from reading this either.
  writeFileSync(plan, '{')
  const { instructions } = await (await agent(t, plan)).ask('initialize', {})
  assert.ok(instructions.startsWith(helper))
})
