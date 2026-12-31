import { test, expect, type Page } from '@playwright/test'
import { proof } from './agent.mjs'

type Fields = Record<string, unknown>
const parts = ['shop', 'shop/cart.ts', 'app', 'app/screen.ts']
const map = {
  version: 1,
  project: 'store',
  nodes: [
    ...parts.map((id) => ({
      id,
      label: id.split('/').at(-1),
      type: id.includes('.') ? 'file' : 'folder',
      parent: id.includes('/') ? id.split('/')[0] : undefined,
    })),
    { id: 'show', label: 'show()', type: 'function', parent: 'app/screen.ts', tags: ['entry'] },
    { id: 'draw', label: 'draw()', type: 'function', parent: 'app/screen.ts' },
    { id: 'GET /total', label: 'GET /total', type: 'endpoint', parent: 'shop/cart.ts' },
    { id: 'total', label: 'total()', type: 'function', parent: 'shop/cart.ts' },
  ],
  edges: [
    { from: 'show', to: 'draw', type: 'calls', evidence: 'exact' },
    { from: 'show', to: 'GET /total', type: 'requests', evidence: 'inferred' },
    { from: 'GET /total', to: 'total', type: 'calls', evidence: 'exact' },
    { from: 'app/screen.ts', to: 'shop/cart.ts', type: 'imports', evidence: 'exact' },
  ],
}
const now = new Date().toISOString()
const plan = {
  version: 1,
  project: 'Store',
  goals: [{ id: 'goal1', title: 'Sell without queues' }],
  roadmap: [
    { id: 'phase1', title: 'Cart', goal: 'goal1' },
    { id: 'phase2', title: 'Payment' },
  ],
  tasks: [
    { id: 't1', title: 'Add up the cart', status: 'done', phase: 'phase1', nodes: ['shop'] },
    { id: 't2', title: 'Show the total', status: 'doing', agent: 'codex', phase: 'phase1', nodes: ['show'] },
    { id: 't3', title: 'Round the total', phase: 'phase1', nodes: ['total'], needs: ['t2'], priority: 'high' },
    {
      id: 't4',
      title: 'Pay by card',
      phase: 'phase2',
      steps: [{ text: 'Ask the bank', done: true }, { text: 'Test' }],
    },
  ],
  issues: [{ id: 'i1', title: 'Cents get lost', nodes: ['total'] }],
  gates: [{ id: 'g1', title: 'Tests pass', proof: 'reported' }],
  evidence: [proof({ id: 'e1', title: '12 tests', gate: 'g1', tasks: ['t1'] })],
  rules: [{ id: 'r1', title: 'No floats for money', nodes: ['shop'] }],
  architecture: [
    { id: 'a1', title: 'The shop does not know the app', from: 'shop', to: 'app' },
    { id: 'a2', title: 'The app does not reach into the shop', from: 'app', to: 'shop' },
    { id: 'a3', title: 'The screen does not add up', from: 'app/screen.ts', to: 'total' },
  ],
  nodes: [{ id: 'total', title: 'Adds up all prices' }],
  decisions: [{ id: 'd1', title: 'Keep prices in cents', why: 'Floats lose money.' }],
  agents: [{ id: 'codex', title: 'Codex', seen_at: now }],
  sessions: [
    { id: 's1', title: 'Codex', agent: 'codex', text: 'The cart adds up.', next: 'Round it.', ended_at: now },
  ],
}
const file = (name: string, content: Fields | string) => ({
  name,
  mimeType: 'application/json',
  buffer: Buffer.from(typeof content === 'string' ? content : JSON.stringify(content)),
})
async function open(page: Page, ...files: ReturnType<typeof file>[]) {
  await page.goto('/')
  await page.locator('input[type=file]').setInputFiles(files)
  await page.locator('.workspace').waitFor()
}
const both = (page: Page, changed: Fields = {}) =>
  open(page, file('store.project.json', { ...plan, ...changed }), file('store.json', map))
const mode = (page: Page, name: string) => page.locator('header').getByRole('button', { name })
const menu = (page: Page, name: string) => page.locator('.menu').getByRole('button', { name })
const details = (page: Page) => page.locator('.inspector')

test('the project opens beside the map and each mode keeps its place', async ({ page }) => {
  await both(page)
  await expect(page.locator('.graph .card.active')).toContainText('show()')
  await page.locator('.graph .card').filter({ hasText: 'draw()' }).dblclick()
  await expect(page.locator('.graph .card.active')).toContainText('draw()')
  await mode(page, 'Project').click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Store')
  await expect(page.locator('.lead')).toContainText('Sell without queues')
  await expect(page.locator('.lead')).toContainText('1 of 4 tasks done · 1 with passed evidence')
  await expect(page.locator('.next')).toContainText('Claim Pay by card for phase "Payment".')
  await expect(page.locator('.phases li').first()).toHaveAttribute('data-state', 'active')
  const panel = (name: string) => page.locator('.panel').filter({ has: page.getByRole('heading', { name }) })
  await expect(panel('In progress').locator('.line')).toHaveText(/Show the total.*Codex/)
  await expect(panel('Ready to start').locator('.line')).toHaveText(/Pay by card/)
  await expect(panel('Needs attention')).toContainText('The app does not reach into the shop')
  await expect(panel('Agents')).toContainText('Active')
  await expect(panel('Last sessions')).toContainText('Next: Round it.')
  await menu(page, 'Decisions').click()
  await expect(page.locator('.list .line')).toHaveText(/Keep prices in cents/)
  await mode(page, 'Nodes').click()
  await expect(page.locator('.graph .card.active')).toContainText('draw()')
  // The project mode comes back to the page that was open.
  await mode(page, 'Project').click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Decisions')
  await page.getByTitle('Back', { exact: true }).click()
  await expect(page.locator('.graph .card.active')).toContainText('draw()')
})

test('tasks show what they wait for, and their symbols lead to the map and back', async ({ page }) => {
  await both(page)
  await mode(page, 'Project').click()
  await menu(page, 'Tasks').click()
  const column = (name: string) => page.locator('.board section').and(page.getByLabel(name, { exact: true }))
  await expect(column('To do').locator('.task')).toHaveCount(2)
  await expect(column('In progress').locator('.task')).toContainText('Codex')
  await column('To do').getByText('Round the total').click()
  await expect(details(page)).toContainText('Not finished, because')
  await expect(details(page)).toContainText('Show the total')
  await expect(details(page).getByText('Tests pass')).toBeVisible()
  await details(page).getByRole('button', { name: 'total()' }).click()
  await expect(page.locator('.graph .card.active')).toContainText('total()')
  await expect(details(page)).toContainText('Adds up all prices')
  await expect(details(page)).toContainText('No floats for money')
  await details(page).getByText('Cents get lost').click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Issues')
  await expect(details(page).locator('.title')).toHaveText('Cents get lost')
  await menu(page, 'Tasks').click()
  await page.getByLabel('Filter this page').fill('bank')
  await expect(page.locator('.task')).toHaveText(/Pay by card.*1\/2 steps/)
  await page.getByRole('button', { name: 'List' }).click()
  await expect(page.locator('.list .line')).toHaveCount(1)
})

test('the map shows who works where', async ({ page }) => {
  await both(page)
  const card = (name: string) => page.locator('.graph .card').filter({ hasText: name })
  await expect(card('show()').locator('.work-mark')).toHaveText('Codex')
  await expect(card('draw()').locator('.work-mark')).toHaveCount(0)
  await card('GET /total').dblclick()
  await expect(card('total()').locator('.work-mark')).toHaveText('1')
  await page.getByRole('button', { name: 'Full map', exact: true }).click()
  await expect(page.locator('.full')).toHaveAttribute('data-work', '1')
})

test('a folder with more than the full map can show is still marked as a whole', async ({ page }) => {
  const many = Array.from({ length: 3400 }, (_, i) => {
    const parent = i < 3300 ? 'big' : 'small'
    return { id: 'f' + i, label: 'f' + i + '()', type: 'function', parent }
  })
  const folders = ['big', 'small'].map((id) => ({ id, label: id, type: 'folder' }))
  await open(
    page,
    file('store.json', { ...map, nodes: [...folders, ...many], edges: [] }),
    file('store.project.json', {
      ...plan,
      tasks: [{ id: 't1', title: 'Split it', nodes: ['big'], status: 'doing' }],
      issues: [],
    })
  )
  await page.getByRole('button', { name: 'Full map', exact: true }).click()
  await expect(page.getByText('more inside', { exact: false })).toBeVisible()
  await expect(page.locator('.full')).toHaveAttribute('data-work', '1')
})

test('boundaries are checked against the links of the map', async ({ page }) => {
  await both(page)
  await mode(page, 'Project').click()
  await menu(page, 'Architecture').click()
  const line = (name: string) => page.locator('.line').filter({ hasText: name })
  await expect(line('does not know the app')).toContainText('Kept')
  await expect(line('does not reach into')).toContainText('Broken')
  // The way over an endpoint is no direct link.
  await expect(line('does not add up')).toContainText('Kept')
  await line('does not reach into').click()
  await expect(details(page)).toContainText('requests · Inferred')
  await page.getByRole('button', { name: 'Show on the map' }).click()
  await expect(page.locator('.heading')).toContainText('Trace path')
  await expect(page.locator('.graph .card')).toHaveCount(2)
})

test('one part of the map limits every page', async ({ page }) => {
  await both(page)
  await mode(page, 'Project').click()
  await expect(page.locator('.part')).toHaveText([/app.*0\/1.*Codex/, /shop.*1\/2.*1 open issue/])
  await page.locator('.part').first().click()
  await expect(page.getByLabel('Part of the map')).toHaveValue('app')
  await expect(page.locator('.lead')).toContainText('0 of 1 tasks done')
  await expect(menu(page, 'Issues')).toHaveText('Issues')
  // The evidence belongs to a task of the other part.
  await expect(menu(page, 'Evidence')).toHaveText('Evidence')
  await menu(page, 'Tasks').click()
  await expect(page.locator('.task')).toHaveText(/Show the total/)
  await menu(page, 'Decisions').click()
  await expect(page.locator('.list .line')).toHaveCount(1)
  await page.getByLabel('Part of the map').selectOption('')
  await menu(page, 'Tasks').click()
  await expect(page.locator('.task')).toHaveCount(4)
})

test('requests between apps are followed like calls', async ({ page }) => {
  await both(page)
  await expect(page.locator('.graph .card')).toHaveText([/show\(\)/, /draw\(\)/, /GET \/total/])
  await expect(page.locator('.heading')).toContainText('calls, requests')
  await page.locator('.graph .card').filter({ hasText: 'GET /total' }).dblclick()
  await expect(details(page)).toContainText('Called by')
  await page.getByRole('button', { name: 'Potential impact' }).click()
  await expect(page.locator('table')).toContainText('show()')
})

test('a project without a map starts with its plan and takes the map later', async ({ page }) => {
  await open(page, file('store.project.json', plan))
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Store')
  await menu(page, 'Tasks').click()
  await page.getByText('Round the total').click()
  await expect(details(page).locator('.node-link')).toHaveText(/total.*Not on the map/)
  await page.locator('input[type=file]').setInputFiles(file('store.json', map))
  await expect(page.locator('.graph .card.active')).toContainText('show()')
  await expect(mode(page, 'Todo')).toContainText('1')
  // The plan of another project goes away with it.
  await page.locator('input[type=file]').setInputFiles(file('other.json', { ...map, project: 'other' }))
  await expect(mode(page, 'Todo')).toHaveText('Todo')
})

test('without a project file the page explains how agents get the tools', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await open(page, file('store.json', map))
  await mode(page, 'Project').click()
  await expect(page.locator('.welcome')).toContainText('store.project.json')
  await page.getByRole('button', { name: 'Copy' }).first().click()
  await expect(page.getByRole('button', { name: 'Copied' })).toBeVisible()
  const copied = JSON.parse(await page.evaluate(() => navigator.clipboard.readText()))
  expect(copied.mcpServers.codingflownode.args.at(-1)).toContain('store.project.json')
  await expect(details(page)).toHaveCount(0)
})

test('changes of the file show up, and a broken version keeps the last good one', async ({ page }) => {
  const write = (content: Fields | string) =>
    page.evaluate(
      (text) => {
        const shared = window as unknown as { file: File; clock?: number }
        shared.clock = (shared.clock ?? 0) + 1000
        shared.file = new File([text], 'store.project.json', { lastModified: shared.clock })
      },
      typeof content === 'string' ? content : JSON.stringify(content)
    )
  await page.addInitScript(() => {
    const shared = window as unknown as Fields & { file: File }
    shared.showOpenFilePicker = async () => [{ getFile: async () => shared.file }]
  })
  await page.goto('/')
  await write(plan)
  await page.keyboard.press('Control+o')
  await menu(page, 'Tasks').click()
  await expect(page.locator('.task')).toHaveCount(4)
  await write({ ...plan, tasks: [...plan.tasks, { id: 't5', title: 'Print a receipt' }] })
  await expect(page.locator('.task[data-fresh]')).toHaveText(/Print a receipt/)
  await expect(page.locator('.task')).toHaveCount(5)
  await write('{"version": 1, "project": "Store", "tasks": [{"id": "t1", "status": "later"}]}')
  await expect(page.getByRole('alert')).toContainText('The last good version is shown.')
  await expect(page.getByRole('alert')).toContainText('status')
  await expect(page.locator('.task')).toHaveCount(5)
  await write(plan)
  await expect(page.getByRole('alert')).toHaveCount(0)
  await expect(page.locator('.task')).toHaveCount(4)
})

for (const [width, height] of [
  [1920, 1080],
  [1280, 720],
  [1024, 700],
])
  test(`every page fits at ${width} × ${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await both(page)
    await mode(page, 'Project').click()
    const names = await page.locator('.menu button').allInnerTexts()
    expect(names).toHaveLength(20)
    for (const name of names) {
      await menu(page, name.split('\n')[0]).click()
      const wide = await page.locator('.page').evaluate((e) => e.scrollWidth - e.clientWidth)
      // Only the board may be wider than its page. It scrolls on its own.
      if (!name.startsWith('Tasks')) expect(wide, name).toBe(0)
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), name).toBe(0)
    }
    expect((await page.locator('.menu').boundingBox())!.width).toBeLessThanOrEqual(215)
  })

test('a narrow window opens the menu over the page and closes it after a choice', async ({ page }) => {
  await page.setViewportSize({ width: 700, height: 800 })
  await both(page)
  await mode(page, 'Project').click()
  await expect(page.locator('.menu')).toHaveCount(0)
  await page.getByTitle('Toggle menu').click()
  const color = await page.locator('.menu').evaluate((e) => getComputedStyle(e).backgroundColor)
  expect(color).toMatch(/^rgb\(/)
  await menu(page, 'Rules').click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Rules')
  await expect(page.locator('.menu')).toHaveCount(0)
})
