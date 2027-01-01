import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { agent, folder } from './agent.mjs'

const pack = 'target/release/cfn-pack'
// Every function calls the one before it.
const chain = (count) =>
  JSON.stringify({
    version: 1,
    project: 'shop',
    nodes: Array.from({ length: count }, (_, i) => ({ id: 'f' + i, label: 'f' + i, type: 'function' })),
    edges: Array.from({ length: count - 1 }, (_, i) => ({ from: 'f' + (i + 1), to: 'f' + i, type: 'calls' })),
  })
function packed(home, count, name = 'shop.cfn') {
  const source = join(home, name + '.source')
  writeFileSync(source + '.json', chain(count))
  execFileSync(pack, [source + '.json', join(home, name)])
  return join(home, name)
}

test('a map named in the settings is read without the app', { timeout: 30000 }, async (t) => {
  const file = packed(folder(t), 30)
  const before = readFileSync(file)
  const me = await agent(t, file, 'me', '--map')
  const { tools } = await me.ask('tools/list')
  assert.deepEqual(
    tools.map(({ name }) => name),
    ['map_status', 'search_symbols', 'symbol_detail', 'neighbors', 'trace_path', 'impact']
  )
  const { handle } = await me.call('map_status')
  const ask = (tool, args) => me.call(tool, { handle, ...args })
  assert.ok((await ask('search_symbols', { text: 'f29' })).nodes.some(({ id }) => id === 'f29'))
  assert.equal((await ask('symbol_detail', { id: 'f3' })).nodes[0].id, 'f3')
  assert.deepEqual(
    (await ask('neighbors', { id: 'f3', direction: 'in' })).edges.map(({ from }) => from),
    ['f4']
  )
  assert.equal((await ask('trace_path', { id: 'f29', target: 'f0' })).length, 29)
  assert.equal((await ask('impact', { id: 'f0' })).reach.total, 29)
  await assert.rejects(ask('symbol_detail', { id: 'f99' }), /No symbol has this id/)
  assert.deepEqual(readFileSync(file), before)
  assert.ok(!existsSync(file.replace('.cfn', '.project.json')))
})

test('a project file brings its plan and the map beside it', { timeout: 30000 }, async (t) => {
  const home = folder(t)
  const me = await agent(t, join(home, 'shop.project.json'), 'me')
  await assert.rejects(me.call('map_status'), /There is no map at .*shop\.json/)
  packed(home, 5)
  const { handle } = await me.call('map_status')
  assert.equal((await me.call('impact', { handle, id: 'f0' })).reach.total, 4)
  const { tools } = await me.ask('tools/list')
  assert.ok(tools.some(({ name }) => name === 'project_start'))
  // The agent has used the map, so the context of its symbols tells who calls them.
  await me.save('tasks', { title: 'Change the start', nodes: ['f0'] })
  assert.match(JSON.stringify(await me.call('project_context', { nodes: ['f0'] })), /"potential_impact":4/)
})

test('answers follow the file and never mix two versions', { timeout: 30000 }, async (t) => {
  const home = folder(t)
  const file = packed(home, 5)
  const me = await agent(t, file, 'me', '--map')
  const first = await me.call('map_status')
  renameSync(packed(home, 9, 'next.cfn'), file)
  let next = first
  while (next.handle === first.handle) {
    await new Promise((ok) => setTimeout(ok, 100))
    next = await me.call('map_status')
  }
  await assert.rejects(me.call('impact', { handle: first.handle, id: 'f0' }), /The map changed since then/)
  assert.equal((await me.call('impact', { handle: next.handle, id: 'f0' })).reach.total, 8)
})

test('a damaged map gives no answer until a clean one takes its place', { timeout: 30000 }, async (t) => {
  const home = folder(t)
  const file = packed(home, 400)
  const bytes = readFileSync(file)
  const broken = Buffer.from(bytes)
  const at = broken.lastIndexOf('f399')
  broken.write('f398', at)
  writeFileSync(file, broken)
  const me = await agent(t, file, 'me', '--map')
  await assert.rejects(me.call('map_status'), /integrity check/)
  writeFileSync(file, bytes)
  const { handle } = await me.call('map_status')
  assert.equal((await me.call('impact', { handle, id: 'f0' })).reach.total, 399)
})

test('other formats are packed into a copy that goes away at the end', { timeout: 30000 }, async (t) => {
  const home = folder(t)
  const file = join(home, 'shop.json')
  writeFileSync(file, chain(4))
  const temp = folder(t)
  const call = { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'map_status', arguments: {} } }
  const run = (...args) =>
    spawnSync(process.execPath, ['desktop/bridge/client.cjs', ...args], {
      encoding: 'utf8',
      input: JSON.stringify(call) + '\n',
      env: { HOME: '/nonexistent', TMPDIR: temp },
      timeout: 15000,
    })
  const { status, stdout } = run(file, '--map')
  assert.equal(status, 0)
  assert.ok(JSON.parse(stdout).result.structuredContent.handle)
  assert.deepEqual(readdirSync(temp), [])
  assert.deepEqual(readdirSync(home), ['shop.json'])
  const nameless = run('--map')
  assert.equal(nameless.status, 1)
  assert.match(nameless.stderr, /Name the map or the project file first/)
})
