import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resolve, join } from 'node:path'
import { tmpdir } from 'node:os'
import { spawn, execFileSync } from 'node:child_process'
import { readFileSync, copyFileSync, rmSync, mkdtempSync } from 'node:fs'
import { once } from 'node:events'
import { createInterface } from 'node:readline'
import { _electron } from 'playwright'

test(
  'desktop verifies a renamed map, limits agent access and preserves source bytes',
  { timeout: 45000 },
  async () => {
    const home = mkdtempSync(join(tmpdir(), 'cfn-desktop-'))
    const moved = join(home, 'Moved map Δ.cfn')
    const env = { ...process.env, HOME: home, XDG_CONFIG_HOME: join(home, 'config') }
    const provided = process.env.CFN_TEST_MAP
    const pack = resolve('target/release/cfn-pack')
    if (provided) copyFileSync(provided, moved)
    else execFileSync(pack, ['generate', '100', '200', moved])
    const before = readFileSync(moved)
    const binary = process.env.CFN_TEST_BINARY
    const app = await _electron.launch({
      env,
      ...(binary ? { executablePath: resolve(binary), args: [moved] } : { args: ['.', moved] }),
    })
    let client
    try {
      const page = await app.firstWindow()
      page.setDefaultTimeout(10000)
      const errors = []
      page.on('pageerror', (error) => errors.push(error.message))
      await page.getByText('Integrity verified').waitFor()
      await page.locator('.card').first().waitFor()
      if (provided) {
        await page.keyboard.press('Control+k')
        await page.locator('dialog input').fill('main()')
        await page.locator('.matches button').filter({ hasText: 'native/src/main.rs' }).click()
        await page.getByText('Trace path', { exact: true }).click()
        await page.locator('dialog input').fill('serve()')
        await page.locator('.matches button').filter({ hasText: 'native/src/reader/mod.rs' }).click()
        const steps = page.locator('.timeline button')
        await steps.nth(2).waitFor()
        assert.deepEqual(await steps.locator('b').allTextContents(), ['main()', 'run()', 'serve()'])
        await steps.first().click()
        await page.getByRole('button', { name: 'Call tree' }).click()
        const calls = page.getByRole('dialog', { name: 'Call tree' })
        const path = ['run()', 'serve()', 'run()', 'walk()', 'adjacent()', 'node()', 'rusqlite::Row::get()']
        for (const label of path) {
          await calls.locator('.call-next').filter({ hasText: label }).first().click()
          await calls.locator('.call-detail h2').filter({ hasText: label }).waitFor()
        }
        await calls.getByText('External API boundary.', { exact: false }).waitFor()
        assert.deepEqual(await calls.locator('.call-trail b').allTextContents(), ['main()', ...path])
        await calls.getByTitle('Close call tree').click()
        await steps.last().click()
        await page.getByText('Potential impact', { exact: true }).click()
        await page.locator('tbody button').filter({ hasText: 'main()' }).waitFor()
        assert.deepEqual(await page.locator('tbody button').allTextContents(), ['run()', 'main()'])
      }
      // Approval is mocked only in this isolated test process with its own temporary home.
      await app.evaluate(({ dialog }) => {
        dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false })
      })
      await page.getByTitle('Share with an agent').click()
      await page.getByTitle('Revoke agent access').waitFor()
      client = spawn(process.execPath, ['desktop/bridge/client.cjs'], { env, stdio: ['pipe', 'pipe', 'pipe'] })
      const lines = createInterface({ input: client.stdout })
      let seq = 0
      async function ask(name, args) {
        const receive = once(lines, 'line', { signal: AbortSignal.timeout(5000) })
        client.stdin.write(
          JSON.stringify({ jsonrpc: '2.0', id: ++seq, method: 'tools/call', params: { name, arguments: args } }) +
            '\n',
        )
        return JSON.parse((await receive)[0]).result
      }
      const status = await ask('map_status', {})
      const handle = status.structuredContent.handle
      assert.ok(handle)
      assert.ok((await ask('symbol_detail', { id: '0', handle: 'invalid' })).isError)
      if (provided) {
        const from = 'native/src/main.rs::main',
          to = 'native/src/reader/mod.rs::serve'
        const trace = await ask('trace_path', { handle, id: from, target: to, depth: 3 })
        assert.deepEqual(trace.structuredContent.path, [from, 'native/src/main.rs::run', to])
        assert.ok(trace.structuredContent.nodes.every((n) => !n.file && !n.summary))
      } else {
        const details = await ask('symbol_detail', { handle, id: '0' })
        assert.equal(details.structuredContent.nodes[0].label, 'function_0')
      }
      await page.getByTitle('Revoke agent access').click()
      await page.getByTitle('Share with an agent').waitFor()
      assert.ok((await ask('map_status', {})).isError)
      assert.deepEqual(errors, [])
      assert.ok(before.equals(readFileSync(moved)))
    } finally {
      client?.kill()
      await app.close()
      rmSync(home, { recursive: true, force: true })
    }
  },
)
