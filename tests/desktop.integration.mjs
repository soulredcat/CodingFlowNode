import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resolve, join } from 'node:path'
import { tmpdir } from 'node:os'
import { spawn, execFileSync } from 'node:child_process'
import { accessSync, constants, readFileSync, readdirSync, copyFileSync } from 'node:fs'
import { renameSync, rmSync, mkdtempSync, writeFileSync } from 'node:fs'
import { once } from 'node:events'
import { createInterface } from 'node:readline'
import { _electron } from 'playwright'

const pack = resolve('target/release/cfn-pack')
function launch(env, file) {
  const binary = process.env.CFN_TEST_BINARY
  return _electron.launch({
    env,
    ...(binary ? { executablePath: resolve(binary), args: [file] } : { args: ['.', file] }),
  })
}
// Approval is mocked only in these isolated test processes with their own temporary home.
const approve = (app) =>
  app.evaluate(({ dialog }) => {
    dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false })
  })
function agent(env) {
  const client = spawn(process.execPath, ['desktop/bridge/client.cjs'], { env, stdio: ['pipe', 'pipe', 'pipe'] })
  const lines = createInterface({ input: client.stdout })
  let seq = 0
  async function ask(name, args) {
    const receive = once(lines, 'line', { signal: AbortSignal.timeout(5000) })
    client.stdin.write(
      JSON.stringify({ jsonrpc: '2.0', id: ++seq, method: 'tools/call', params: { name, arguments: args } }) + '\n'
    )
    return JSON.parse((await receive)[0]).result
  }
  return { ask, close: () => client.kill() }
}

test(
  'desktop verifies a renamed map, limits agent access and preserves source bytes',
  { timeout: 45000 },
  async () => {
    const home = mkdtempSync(join(tmpdir(), 'cfn-desktop-'))
    const moved = join(home, 'Moved map Δ.cfn')
    const env = { ...process.env, HOME: home, XDG_CONFIG_HOME: join(home, 'config') }
    const provided = process.env.CFN_TEST_MAP
    if (provided) copyFileSync(provided, moved)
    else execFileSync(pack, ['generate', '100', '200', moved])
    const before = readFileSync(moved)
    const app = await launch(env, moved)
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
      await approve(app)
      await page.getByTitle('Share with an agent').click()
      await page.getByTitle('Revoke agent access').waitFor()
      client = agent(env)
      const { ask } = client
      const status = await ask('map_status', {})
      const handle = status.structuredContent.handle
      assert.ok(handle)
      assert.ok((await ask('symbol_detail', { id: '0', handle: 'invalid' })).isError)
      if (provided) {
        const from = 'native/src/main.rs::main',
          to = 'native/src/reader/mod.rs::serve'
        const trace = await ask('trace_path', { handle, id: from, target: to })
        const { found, steps } = trace.structuredContent
        assert.ok(found && steps.every((step) => !step.file && !step.summary))
        assert.deepEqual(
          steps.map((step) => step.id),
          [from, 'native/src/main.rs::run', to]
        )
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
      client?.close()
      await app.close()
      rmSync(home, { recursive: true, force: true })
    }
  }
)

test('desktop opens JSON and follows files that change', { timeout: 60000 }, async () => {
  const home = mkdtempSync(join(tmpdir(), 'cfn-follow-'))
  const env = { ...process.env, HOME: home, XDG_CONFIG_HOME: join(home, 'config') }
  const project = (...names) =>
    JSON.stringify({
      version: 1,
      project: 'live',
      nodes: ['main()', ...names].map((id, i) => ({ id, label: id, type: 'function', tags: i ? [] : ['entry'] })),
      edges: names.map((to) => ({ from: 'main()', to, type: 'calls', evidence: 'exact' })),
    })
  const live = join(home, 'Live map Δ.json')
  // Most programs replace a file at once. Some write into the open one.
  const replace = (file, text) => {
    writeFileSync(file + '.next', text)
    renameSync(file + '.next', file)
  }
  writeFileSync(live, project('price()'))
  const app = await launch(env, live)
  const copies = join(await app.evaluate(({ app }) => app.getPath('userData')), 'open-maps')
  let client
  try {
    const page = await app.firstWindow()
    page.setDefaultTimeout(10000)
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))
    const card = (name) => page.locator('.card').filter({ hasText: name })
    await page.getByText('Integrity verified').waitFor()
    await card('price()').click()
    await page.locator('.card[aria-current]').filter({ hasText: 'price()' }).waitFor()
    await page.getByTitle('Back').click()
    await approve(app)
    await page.getByTitle('Share with an agent').click()
    await page.getByTitle('Revoke agent access').waitFor()
    client = agent(env)
    const status = async () => (await client.ask('map_status', {})).structuredContent
    let first = await status()

    // The agent writes a new version, sees it at once and keeps its access.
    replace(live, project('price()', 'save()'))
    await page.locator('.card[data-fresh]').filter({ hasText: 'save()' }).waitFor()
    assert.equal(await page.getByTitle('Forward').isEnabled(), true)
    // The last handle belongs to the version before, so nothing of the two gets mixed.
    const stale = await client.ask('search_symbols', { handle: first.handle, text: 'save' })
    assert.ok(stale.isError)
    assert.match(stale.content[0].text, /The map changed since then.*Call map_status/)
    const { revision } = first
    first = await status()
    const found = await client.ask('search_symbols', { handle: first.handle, text: 'save' })
    assert.deepEqual(
      found.structuredContent.nodes.map((n) => n.id),
      ['save()']
    )
    assert.notEqual(found.structuredContent.revision, revision)

    // More callers than one reply can hold arrive in pages.
    const callers = Array.from({ length: 900 }, (_, i) => 'src/some/longer/path/to/module.rs::caller' + i + '()')
    const large = JSON.parse(project('price()', 'save()'))
    large.nodes.push(...callers.map((id) => ({ id, label: id, type: 'function' })))
    large.edges.push(
      ...callers.map((from, i) => ({
        from,
        to: i % 3 ? callers[i - 1] : 'save()',
        type: 'calls',
        evidence: 'exact',
      }))
    )
    replace(live, JSON.stringify(large))
    await page.locator('footer').filter({ hasText: '903 symbols' }).waitFor()
    first = await status()
    const affected = []
    let more = ''
    do {
      const args = { handle: first.handle, id: 'save()', ...(more && { after: more }) }
      const { isError, structuredContent: part } = await client.ask('impact', args)
      assert.ok(!isError)
      assert.deepEqual([part.reach.total, part.reach.furthest, part.partial], [901, 3, false])
      affected.push(...part.nodes.map((n) => n.id))
      more = part.more
    } while (more)
    assert.deepEqual(affected.toSorted(), ['main()', 'save()', ...callers].toSorted())

    // Long routes and lists with long IDs arrive in pages too, and a refusal says why.
    const long = Array.from({ length: 160 }, (_, i) => 'src/' + 'very/deep/'.repeat(24) + 'step' + i + '()')
    const chain = JSON.parse(project(...long.slice(0, 1)))
    chain.nodes.push(...long.slice(1).map((id) => ({ id, label: id.slice(-9), type: 'function' })))
    chain.edges = long.map((to, i) => ({ from: long[i - 1] ?? 'main()', to, type: 'calls', evidence: 'exact' }))
    chain.edges.push(...long.slice(1).map((to) => ({ from: 'main()', to, type: 'imports', evidence: 'exact' })))
    replace(live, JSON.stringify(chain))
    await page.locator('footer').filter({ hasText: '161 symbols' }).waitFor()
    first = await status()
    const collect = async (tool, args, list) => {
      const [found, pages] = [[], []]
      for (let after = ''; !pages.length || after;) {
        const { isError, structuredContent: part } = await client.ask(tool, {
          handle: first.handle,
          ...args,
          ...(after && { after }),
        })
        assert.ok(!isError)
        found.push(...part[list])
        pages.push(part)
        after = part.more
      }
      return { found, pages }
    }
    const route = await collect('trace_path', { id: 'main()', target: long.at(-1) }, 'steps')
    assert.deepEqual(
      route.found.map((step) => step.id),
      ['main()', ...long]
    )
    assert.ok(route.pages.length > 1 && route.pages[0].length === 160)
    assert.deepEqual(route.found[1].by, [{ type: 'calls', evidence: 'exact' }])
    const matches = await collect('search_symbols', { text: 'step1' }, 'nodes')
    assert.equal(new Set(matches.found.map((node) => node.id)).size, 71)
    const refused = async (tool, args) => (await client.ask(tool, args)).content[0].text
    assert.match(await refused('symbol_detail', { handle: first.handle, id: 'gone' }), /No symbol has this id/)
    assert.match(await refused('symbol_detail', { handle: 'old', id: 'main()' }), /map_status/)
    replace(live, project('price()', 'save()'))
    await page.locator('footer').filter({ hasText: '3 symbols' }).waitFor()

    // A broken version leaves the last one in use and says what is wrong.
    writeFileSync(live, project('price()').slice(0, -40))
    await page.getByRole('alert').filter({ hasText: 'not valid JSON' }).waitFor()
    await card('save()').click()
    await page.locator('.card[aria-current]').filter({ hasText: 'save()' }).waitFor()
    writeFileSync(live, project('price()', 'load()'))
    await page.getByText('save() is no longer in the map.').waitFor()
    await page.getByRole('alert').waitFor({ state: 'detached' })
    assert.equal(readFileSync(live, 'utf8'), project('price()', 'load()'))

    // A packed map is read in place. Another one takes over even while it is in use.
    const [packed, next] = [join(home, 'packed.cfn'), join(home, 'next.cfn')]
    for (const [file, names] of [
      [packed, ['open()']],
      [next, ['open()', 'close()']],
    ]) {
      writeFileSync(live + '.source', project(...names))
      execFileSync(pack, [live + '.source', file])
    }
    await app.evaluate(({ dialog }, file) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] })
    }, packed)
    await page.keyboard.press('Control+o')
    await card('open()').waitFor()
    await page.getByText('Integrity verified').waitFor()
    assert.ok((await client.ask('map_status', {})).isError, 'another map needs new consent')
    renameSync(next, packed)
    await card('open()').click()
    await page.locator('.card[aria-current]').filter({ hasText: 'open()' }).waitFor()
    await page.getByTitle('Back').click()
    await card('close()').waitFor()
    await page.getByText('Integrity verified').waitFor()
    assert.deepEqual(errors, [])
  } finally {
    client?.close()
    await app.close()
    const left = readdirSync(copies)
    rmSync(home, { recursive: true, force: true })
    assert.deepEqual(left, [], 'private copies are removed')
  }
})

test('desktop shows the plan beside a map while agents change it', { timeout: 60000 }, async () => {
  const home = mkdtempSync(join(tmpdir(), 'cfn-plan-'))
  const env = { ...process.env, HOME: home, XDG_CONFIG_HOME: join(home, 'config') }
  const map = join(home, 'shop.json')
  const plan = join(home, 'shop.project.json')
  const nodes = [
    { id: 'src', label: 'src', type: 'folder' },
    { id: 'main.rs', label: 'main.rs', type: 'file', parent: 'src' },
    { id: 'main()', label: 'main()', type: 'function', parent: 'main.rs', tags: ['entry'] },
  ]
  writeFileSync(map, JSON.stringify({ version: 1, project: 'shop', nodes, edges: [] }))
  let app = await launch(env, map)
  let client
  try {
    let page = await app.firstWindow()
    page.setDefaultTimeout(10000)
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))
    const tab = () => page.locator('header').getByRole('button', { name: 'Project' })
    await page.getByText('Integrity verified').waitFor()
    await tab().click()
    await page.locator('.welcome').waitFor()
    // Pressing the button would replace what the person at this computer has copied.
    const states = await page.evaluate(async () => {
      const ask = async (name) => (await navigator.permissions.query({ name })).state
      return [await ask('clipboard-write'), await ask('clipboard-read')]
    })
    assert.deepEqual(states, ['granted', 'denied'])
    const copied = await page.locator('.snippet pre').first().textContent()
    const { command, args, env: extra } = JSON.parse(copied).mcpServers.codingflownode
    assert.equal(args.at(-1), plan)
    // The app knows its own files, also those inside its archive, and whether this account could change them.
    let writable = true
    try {
      accessSync(args[0], constants.W_OK)
    } catch {
      writable = false
    }

    // The copied settings start the tools as they are.
    client = spawn(command, args, { env: { ...env, ...extra }, stdio: ['pipe', 'pipe', 'inherit'] })
    const lines = createInterface({ input: client.stdout })
    let seq = 0
    const ask = async (method, params) => {
      const receive = once(lines, 'line', { signal: AbortSignal.timeout(5000) })
      client.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: ++seq, method, params }) + '\n')
      const { result } = JSON.parse((await receive)[0])
      assert.ok(result && !result.isError, JSON.stringify(result))
      return result
    }
    const call = (name, fields) => ask('tools/call', { name, arguments: fields })
    await ask('initialize', { protocolVersion: '2025-11-25', clientInfo: { name: 'helper' } })
    await call('project_save', { part: 'tasks', fields: { title: 'Write it', nodes: ['main()'] } })
    await page.locator('.lead').filter({ hasText: '0 of 1 tasks done' }).waitFor()
    await page.locator('.menu').getByRole('button', { name: 'Rules' }).click()
    const lock = await page.locator('.protection').textContent()
    assert.match(lock, writable ? /^Not locked on this computer/ : /^Locked on this computer/)
    assert.equal(await page.getByRole('alert').count(), 0)
    await page.locator('.menu').getByRole('button', { name: 'Overview' }).click()
    await call('task_claim', {})
    await page.locator('.panel').filter({ hasText: 'In progress' }).locator('.line').waitFor()
    await page.locator('header').getByRole('button', { name: 'Nodes' }).click()
    await page.locator('.work-mark').filter({ hasText: 'helper' }).waitFor()

    // Phases, reasons and discussions reach the list, and the structure comes from the reader of the map.
    const phase = { part: 'roadmap', fields: { title: 'Build' } }
    await call('project_save', { entries: [phase, { part: 'tasks', id: 'task1', fields: { phase: 'phase1' } }] })
    await call('task_report', { id: 'task1', status: 'blocked', reason: 'No compiler here.' })
    await call('discuss', { title: 'Where do we build?', text: 'This computer is too old.', tasks: ['task1'] })
    await page.locator('header').getByRole('button', { name: 'Todo' }).click()
    const task = page.locator('.item[data-section=tasks]')
    await task.locator('.why').filter({ hasText: 'No compiler here.' }).waitFor()
    await task.getByTitle('Open the discussion').click()
    await page.locator('.thread').filter({ hasText: 'This computer is too old.' }).waitFor()
    await page.locator('header').getByRole('button', { name: 'Structure' }).click()
    await page.locator('.plate').filter({ hasText: 'src' }).filter({ hasText: '1 file · 1 symbol' }).waitFor()
    await page.locator('.plate[aria-selected=true]').filter({ hasText: 'main()' }).waitFor()
    client.stdin.end()
    await once(client, 'exit')

    // A version that cannot be read leaves the last one on screen.
    const good = readFileSync(plan, 'utf8')
    writeFileSync(plan, good.slice(0, 60))
    await tab().click()
    await page.getByRole('alert').filter({ hasText: 'last good version' }).waitFor()
    await page.locator('.lead').filter({ hasText: '0 of 1 tasks done' }).waitFor()
    writeFileSync(plan, good)
    await page.getByRole('alert').waitFor({ state: 'detached' })
    assert.deepEqual(errors, [])
    await app.close()

    // The plan alone opens too, also before there is a map.
    rmSync(map)
    app = await launch(env, plan)
    page = await app.firstWindow()
    page.setDefaultTimeout(10000)
    await page.locator('.lead').filter({ hasText: '0 of 1 tasks done' }).waitFor()
    assert.equal(readFileSync(plan, 'utf8'), good)
  } finally {
    client?.kill()
    await app.close()
    rmSync(home, { recursive: true, force: true })
  }
})
