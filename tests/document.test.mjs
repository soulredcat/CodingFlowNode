import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const { Document } = createRequire(import.meta.url)('../desktop/bridge/map/document.cjs')
const pack = resolve('target/release/cfn-pack')
const project = (...names) =>
  JSON.stringify({
    version: 1,
    project: 'live',
    nodes: names.map((id) => ({ id, label: id, type: 'function' })),
    edges: [],
  })

// Open a map from its own folder and hand over everything that a test may look at.
async function using(name, prepare, check) {
  const home = mkdtempSync(join(tmpdir(), 'cfn-document-'))
  const cache = join(home, 'cache')
  mkdirSync(cache)
  const file = join(home, name)
  prepare(file)
  const messages = []
  const map = new Document(pack, cache, file, (message) => message && messages.push(message))
  try {
    await map.open()
    await check({ map, file, cache, messages })
  } finally {
    map.close()
    const left = readdirSync(cache)
    rmSync(home, { recursive: true, force: true })
    assert.deepEqual(left, [], 'private copies are removed')
  }
}
const packed =
  (...names) =>
  (file) => {
    writeFileSync(file + '.json', project(...names))
    execFileSync(pack, [file + '.json', file])
  }
const names = async (map) => (await map.query({ op: 'children' })).nodes.map((n) => n.id).sort()

// Ask without a break until the next version answers. No question may fail on the way.
async function untilNext(map) {
  const limit = Date.now() + 15000
  const { version } = map
  while (map.version === version) {
    assert.ok(Date.now() < limit, 'the next version is read')
    await Promise.all([names(map), names(map), names(map)])
  }
}

test('questions survive a packed map that is replaced', { timeout: 30000 }, () =>
  using('map.cfn', packed('a'), async ({ map, file, cache, messages }) => {
    assert.deepEqual(await names(map), ['a'])
    assert.deepEqual(readdirSync(cache), [], 'a packed map needs no copy')
    packed('a', 'b')(file + '.next')
    renameSync(file + '.next', file)
    await untilNext(map)
    assert.deepEqual(await names(map), ['a', 'b'])
    assert.deepEqual(messages, [])
  })
)

test('a new version replaces the reader and the copy of the last one', { timeout: 30000 }, () =>
  using(
    'map.json',
    (file) => writeFileSync(file, project('a')),
    async ({ map, file, cache, messages }) => {
      const { child } = map.reader
      const [copy] = readdirSync(cache)
      writeFileSync(file, project('a', 'b'))
      await untilNext(map)
      assert.deepEqual(await names(map), ['a', 'b'])
      assert.ok(child.killed, 'the last reader ends')
      assert.ok(!existsSync(join(cache, copy)), 'the last copy is removed')
      assert.equal(readdirSync(cache).length, 1)
      assert.deepEqual(messages, [])
    }
  )
)

test('a map that is damaged in place closes with a reason', { timeout: 30000 }, () =>
  using('map.cfn', packed('a'), async ({ map, file, messages }) => {
    writeFileSync(file, 'damaged')
    const limit = Date.now() + 15000
    while (!map.closed && Date.now() < limit) await new Promise((done) => setTimeout(done, 50))
    assert.equal(messages.length, 1)
    assert.match(messages[0], /not valid JSON/)
    await assert.rejects(names(map))
  })
)
