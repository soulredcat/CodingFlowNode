import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { flowOf } from '../desktop/bridge/map/flow.mjs'

const require = createRequire(import.meta.url)
const { Document } = require('../desktop/bridge/map/document.cjs')
const { answer } = require('../desktop/bridge/map/answer.cjs')

test('a handle never mixes two versions of a map', { timeout: 30000 }, async () => {
  const home = mkdtempSync(join(tmpdir(), 'cfn-answer-'))
  const file = join(home, 'map.json')
  const write = (revision, count) =>
    writeFileSync(
      file,
      JSON.stringify({
        version: 1,
        project: 'live',
        source_revision: revision,
        nodes: Array.from({ length: count }, (_, i) => ({ id: 'f' + i, label: 'f' + i, type: 'function' })),
        edges: Array.from({ length: count - 1 }, (_, i) => ({ from: 'f' + (i + 1), to: 'f0', type: 'calls' })),
      })
    )
  write('one', 400)
  const map = new Document(resolve('target/release/cfn-pack'), home, file, () => {})
  const ask = (name, args) => answer(map, 'me', { name, args }, flowOf)
  try {
    await map.open()
    const first = await ask('map_status')
    const page = await ask('neighbors', { handle: first.handle, id: 'f0', direction: 'in' })
    assert.ok(page.more)
    assert.deepEqual([page.handle, page.revision], [first.handle, first.revision])
    write('two', 600)
    while (map.version === 1) await new Promise((ok) => setTimeout(ok, 50))
    await assert.rejects(
      ask('neighbors', { handle: first.handle, id: 'f0', direction: 'in', after: page.more }),
      /The map changed since then.*Call map_status/
    )
    await assert.rejects(ask('symbol_detail', { handle: 'other.2', id: 'f0' }), /not valid here/)
    const next = await ask('map_status')
    assert.notEqual(next.handle, first.handle)
    assert.equal((await ask('impact', { handle: next.handle, id: 'f0' })).reach.total, 599)
    // A version that is replaced while it answers says nothing.
    map.query = () => undefined
    await assert.rejects(ask('impact', { handle: next.handle, id: 'f0' }), /The map changed/)
  } finally {
    map.close()
    rmSync(home, { recursive: true, force: true })
  }
  assert.match(readFileSync('desktop/bridge/client.cjs', 'utf8'), /startsWith\('The map changed'\)/)
})
