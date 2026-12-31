import { test, expect, type Page } from '@playwright/test'

type Fields = Record<string, unknown>
const map = {
  version: 1,
  project: 'store',
  nodes: [
    { id: 'shop', label: 'shop', type: 'folder' },
    { id: 'app', label: 'app', type: 'folder' },
  ],
  edges: [{ from: 'app', to: 'shop', type: 'imports', evidence: 'exact' }],
}
const message = (by: string, text: string, kind?: string) => ({ by, text, kind, at: new Date().toISOString() })
const plan = {
  version: 1,
  project: 'Store',
  goals: [
    {
      id: 'g',
      title: 'Sell',
      criteria: [{ text: 'Pay in a minute', done: true }, { text: 'Never charge twice' }],
    },
  ],
  limits: [{ id: 'l', title: 'No accounts', text: 'Guests are faster.' }],
  requests: [{ id: 'r', title: 'Gift cards', text: 'Sell gift cards before the holidays.' }],
  roadmap: [
    { id: 'cart', title: 'Cart', goal: 'g' },
    { id: 'pay', title: 'Checkout', goal: 'g' },
    { id: 'card', title: 'Cards', parent: 'pay' },
    { id: 'refund', title: 'Refunds', parent: 'card', reason: 'The owner has to choose a policy.' },
  ],
  tasks: [
    { id: 't1', title: 'Add up', status: 'done', phase: 'cart', nodes: ['shop'] },
    {
      id: 't2',
      title: 'Charge once',
      status: 'blocked',
      phase: 'card',
      agent: 'codex',
      reason: 'The bank is offline',
      nodes: ['shop'],
    },
    { id: 't3', title: 'Store a key', parent: 't2', nodes: ['shop'] },
    { id: 't4', title: 'Expire the key', parent: 't3', nodes: ['app'] },
    { id: 't5', title: 'Receipt', phase: 'pay', needs: ['t2'], nodes: ['app'] },
    { id: 't6', title: 'Clean up', nodes: ['app'] },
  ],
  discussions: [
    {
      id: 'd1',
      title: 'How do we test without the bank?',
      tasks: ['t2'],
      messages: [message('codex', 'Wait for it?'), message('claude', 'Use the test bank.', 'proposal')],
    },
  ],
  notes: [
    {
      id: 'n1',
      title: 'Compare amounts to find repeats',
      kind: 'tried',
      text: 'Two orders cost the same.',
      tasks: ['t2'],
    },
  ],
  agents: [
    { id: 'codex', title: 'Codex', seen_at: new Date().toISOString() },
    { id: 'claude', title: 'Claude', seen_at: new Date().toISOString() },
  ],
}
const file = (name: string, content: unknown) => ({
  name,
  mimeType: 'application/json',
  buffer: Buffer.from(JSON.stringify(content)),
})
async function open(page: Page, changed: Fields = {}) {
  await page.goto('/')
  await page
    .locator('input[type=file]')
    .setInputFiles([file('store.project.json', { ...plan, ...changed }), file('store.json', map)])
  await page.locator('.workspace').waitFor()
  await tab(page, 'Todo')
}
const tab = (page: Page, name: string) => page.locator('.modes').getByRole('button', { name }).click()
const row = (page: Page, name: string) =>
  page.locator('.item').filter({ has: page.locator('b').getByText(name, { exact: true }) })
const names = (page: Page) => page.locator('.item .name b').allInnerTexts()
const details = (page: Page) => page.locator('.inspector')

test('phases, sub-phases and subtasks show what is inside and why they are open', async ({ page }) => {
  await open(page)
  // What is done stays folded.
  expect(await names(page)).toEqual([
    'Cart',
    'Checkout',
    'Cards',
    'Refunds',
    'Charge once',
    'Store a key',
    'Expire the key',
    'Receipt',
    'Without a phase',
    'Clean up',
  ])
  await expect(row(page, 'Checkout').locator('.inside')).toHaveText('2 sub-phases · 4 tasks')
  await expect(row(page, 'Checkout').locator('.done')).toHaveText('0/2')
  await expect(row(page, 'Charge once').locator('.inside')).toHaveText('2 subtasks')
  await expect(row(page, 'Charge once').locator('.why')).toContainText('The bank is offline')
  await expect(row(page, 'Expire the key').locator('i')).toHaveText('2.1.2.1.1')
  await expect(row(page, 'Checkout').locator('.why')).toContainText('Task “Charge once” is blocked')
  await expect(row(page, 'Refunds').locator('.why')).toContainText('The owner has to choose a policy.')
  await expect(row(page, 'Receipt').locator('.why')).toHaveText('Task “Charge once” is not done.')
  await expect(row(page, 'Cart').locator('.why')).toHaveCount(0)
  await row(page, 'Cart').getByTitle('Unfold Cart').click()
  await expect(row(page, 'Add up')).toBeVisible()
  await row(page, 'Checkout').getByTitle('Fold Checkout').click()
  await expect(row(page, 'Expire the key')).toHaveCount(0)
  await page.getByTitle('Fold everything', { exact: true }).click()
  expect(await names(page)).toEqual(['Cart', 'Checkout', 'Without a phase'])
  await page.getByTitle('Unfold everything').click()
  await expect(page.locator('.item')).toHaveCount(11)
})

test('a blocked task leads to the discussion about it', async ({ page }) => {
  await open(page)
  await row(page, 'Charge once').locator('.name').click()
  const thread = details(page).locator('.thread')
  await expect(thread.locator('li')).toHaveText([/Codex.*Wait for it\?/, /Claude.*Proposal.*Use the test bank\./])
  await expect(details(page)).toContainText('Compare amounts to find repeats')
  await expect(details(page)).toContainText('Did not work')
  await row(page, 'Charge once')
    .getByTitle(/Open the discussion/)
    .click()
  await expect(details(page).locator('.title')).toHaveText('How do we test without the bank?')
  await details(page).getByRole('button', { name: 'Charge once' }).click()
  await expect(details(page).locator('.title')).toHaveText('Charge once')
  // The tab stays open while entries lead from one to the next.
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Todo')
  await page.getByTitle('Back', { exact: true }).click()
  await expect(page.locator('.graph')).toBeVisible()
})

test('filters keep the rows around each match', async ({ page }) => {
  await open(page)
  const show = (name: string) => page.getByRole('group', { name: 'Show' }).getByRole('button', { name })
  await expect(show('Open')).toHaveText('Open3')
  await show('Blocked').click()
  expect(await names(page)).toEqual(['Checkout', 'Cards', 'Charge once', 'Receipt'])
  await show('All').click()
  await page.getByLabel('Filter phases and tasks').fill('expire')
  expect(await names(page)).toEqual(['Checkout', 'Cards', 'Charge once', 'Store a key', 'Expire the key'])
  await page.getByLabel('Filter phases and tasks').fill('nothing like this')
  await expect(page.locator('.page')).toContainText('Nothing matches this filter.')
  await page.getByLabel('Filter phases and tasks').fill('')
  await page.getByLabel('Part of the map').selectOption('app')
  await expect(row(page, 'Add up')).toHaveCount(0)
  await expect(row(page, 'Receipt')).toBeVisible()
})

test('the project shows where it goes and what is unclear', async ({ page }) => {
  await open(page)
  await tab(page, 'Project')
  const lead = page.locator('.lead')
  await expect(lead.locator('.goal li')).toHaveText(['Pay in a minute', 'Never charge twice'])
  await expect(lead.locator('.limits')).toContainText('No accounts')
  await expect(lead.locator('.next')).toContainText('Plan Gift cards: link it to a goal, or add tasks for it.')
  await lead.locator('.next').getByRole('button', { name: 'Gift cards' }).click()
  await expect(details(page)).toContainText('Sell gift cards before the holidays.')
  const unclear = page.locator('.panel').filter({ has: page.getByRole('heading', { name: 'Unclear direction' }) })
  await expect(unclear).toContainText('Nothing is planned for it yet')
  await unclear.getByRole('button', { name: /No gate says/ }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Gates')
})

test('a very deep and long plan stays quick and inside the window', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 700 })
  const deep = Array.from({ length: 400 }, (_, i) => ({
    id: 'p' + i,
    title: 'Level ' + i,
    ...(i && { parent: 'p' + (i - 1) }),
  }))
  const tasks = Array.from({ length: 5000 }, (_, i) => ({ id: 't' + i, title: 'Task ' + i, phase: 'p399' }))
  await open(page, { roadmap: deep, tasks, discussions: [], notes: [], requests: [] })
  await expect(row(page, 'Level 0').locator('.inside')).toHaveText('399 sub-phases · 5,000 tasks')
  await expect(row(page, 'Level 59')).toBeVisible()
  await expect(row(page, 'Level 59').locator('i')).toHaveText('…1.1.1')
  await expect(page.locator('.item')).toHaveCount(300)
  await page.getByRole('button', { name: 'Show more of 5400' }).click()
  await expect(page.locator('.item')).toHaveCount(600)
  for (const width of [1024, 700]) {
    await page.setViewportSize({ width, height: 700 })
    expect(await page.locator('.page').evaluate((e) => e.scrollWidth - e.clientWidth), String(width)).toBe(0)
  }
})
