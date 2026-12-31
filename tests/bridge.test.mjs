import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

function messages(calls) {
  const home = mkdtempSync(join(tmpdir(), 'cfn-agent-'))
  try {
    const input =
      calls.map(([method, params], id) => JSON.stringify({ jsonrpc: '2.0', id, method, params })).join('\n') + '\n'
    const result = spawnSync(process.execPath, ['desktop/bridge/client.cjs'], {
      encoding: 'utf8',
      input,
      env: { HOME: home },
      timeout: 5000,
    })
    assert.equal(result.status, 0)
    return result.stdout
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line))
  } finally {
    rmSync(home, { force: true, recursive: true })
  }
}
test('tools are discoverable without access to a map', () => {
  const [intro, listing, discovery] = messages([
    ['initialize', { protocolVersion: '2025-11-25' }],
    ['tools/list'],
    ['server/discover'],
  ])
  assert.equal(intro.result.protocolVersion, '2025-11-25')
  assert.ok(discovery.result.protocolVersions.includes('2026-07-28'))
  assert.equal(listing.result.tools.length, 6)
  for (const t of listing.result.tools) assert.equal(t.annotations.readOnlyHint, true)
})
test('unapproved reads and unknown arguments are denied', () => {
  const [status, invalid] = messages([
    ['tools/call', { name: 'map_status', arguments: {} }],
    [
      'tools/call',
      { name: 'neighbors', arguments: { handle: 'none', id: 'missing', direction: 'in', path: 'extra' } },
    ],
  ])
  assert.equal(status.result.isError, true)
  assert.equal(invalid.result.isError, true)
  assert.match(invalid.result.content[0].text, /Unknown: path/)
})
