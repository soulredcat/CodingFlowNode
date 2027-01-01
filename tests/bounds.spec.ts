import { test, expect, type Page } from '@playwright/test'
import { charter } from '../desktop/bridge/project/charter.mjs'
import { sealOf } from '../desktop/bridge/project/seal.mjs'

const map = { version: 1, project: 'store', nodes: [{ id: 'shop', label: 'shop', type: 'folder' }], edges: [] }
const rule = (fields: { id: string; title: string; [key: string]: unknown }) => ({
  ...fields,
  seal: sealOf('rules', fields),
})
const plan = {
  version: 1,
  project: 'Store',
  goals: [{ id: 'goal1', title: 'Sell' }],
  rules: [
    rule({ id: 'r1', title: 'Whole cents', level: 'must' }),
    rule({ id: 'r2', title: 'Restart the server', level: 'may', by: 'codex' }),
    rule({ id: 'r3', title: 'Read the logs', level: 'may', by: 'owner' }),
    rule({ id: 'r4', title: 'Change payments', level: 'ask', nodes: ['shop/pay'] }),
    rule({ id: 'r5', title: 'Touch the ledger', level: 'never', nodes: ['shop/ledger'] }),
    rule({ id: 'r6', title: 'Use real cards', level: 'never' }),
  ],
  tasks: [
    { id: 't1', title: 'Fix the ledger', nodes: ['shop/ledger/book.ts'] },
    { id: 't2', title: 'Round the fee', nodes: ['shop/pay'] },
  ],
  proposals: [{ id: 'p1', title: 'A cent is missing', text: 'Look', part: 'tasks', entry: 't2', rule: 'r4' }],
}

async function start(page: Page) {
  await page.goto('/')
  const file = (name: string, data: object) => ({
    name,
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(data)),
  })
  await page.locator('input[type=file]').setInputFiles([file('store.json', map), file('store.project.json', plan)])
  await page.getByRole('button', { name: 'Project', exact: true }).click()
}
const menu = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Project' }).getByRole('button', { name })

test('the rules page shows what holds everywhere and what this project adds', async ({ page }) => {
  await start(page)
  await menu(page, 'Rules').click()
  const fixed = page.getByRole('region', { name: 'Fixed rules' })
  for (const [name, items] of [
    ['Absolute', charter.absolute],
    ['Allowed', charter.may],
    ['Ask the owner first', charter.ask],
    ['Never', charter.never],
  ] as const)
    await expect(fixed.getByRole('region', { name }).getByRole('listitem')).toHaveText([...items])
  // The strictest rules come first.
  const lines = page.locator('.list .line')
  await expect(lines.locator('.chip')).toHaveText(['Never', 'Never', 'Ask first', 'Must', 'Allowed', 'Allowed'])
  const details = page.locator('.inspector')
  for (const [title, meaning] of [
    ['Touch the ledger', 'No agent works here'],
    ['Use real cards', 'No agent does this.'],
    ['Change payments', 'Agents need the word of the owner for each task here.'],
    ['Restart the server', 'Does not count yet. The owner has to confirm it'],
    ['Read the logs', 'The owner allows this.'],
  ]) {
    await lines.filter({ hasText: title }).click()
    await expect(details).toContainText(meaning)
  }
  // Somebody who looks for one rule does not want to read all of them.
  await page.getByLabel('Filter this page').fill('ledger')
  await expect(lines).toHaveCount(1)
  await expect(fixed).toHaveCount(0)
})

test('a task says which limit holds it back', async ({ page }) => {
  await start(page)
  await expect(page.locator('.overview')).toContainText('Allows something. The owner has to confirm it')
  await expect(page.locator('.overview')).toContainText('closes shop/ledger/book.ts to agents')
  await menu(page, 'Tasks').click()
  const task = (title: string) => page.locator('.task', { hasText: title })
  await expect(task('Fix the ledger')).toContainText('Waiting')
  await task('Fix the ledger').click()
  const details = page.locator('.inspector')
  await expect(details.locator('.reasons')).toContainText('closes shop/ledger/book.ts to agents')
  await task('Round the fee').click()
  await expect(details.locator('.reasons')).toContainText('waits for the answer of the owner')
  await menu(page, 'Proposals').click()
  await page.locator('.line', { hasText: 'A cent is missing' }).click()
  await expect(details).toContainText('Asks to work on')
  await details.getByRole('button', { name: 'Change payments' }).first().click()
  await expect(details.locator('h2.title')).toHaveText('Change payments')
})

test('the instructions for agents hold every fixed rule', async ({ page }) => {
  await start(page)
  await page.getByRole('button', { name: 'Connect agents' }).click()
  for (const text of Object.values(charter).flat())
    await expect(page.locator('.snippet', { hasText: text })).toHaveCount(1)
})

// What the desktop app finds out about its own files.
for (const { engine, lock, alert } of [
  { engine: { locked: true }, lock: /^Locked on this computer/, alert: '' },
  {
    engine: { locked: false, changed: ['rules.mjs', 'a.mjs', 'b.mjs', 'c.mjs'] },
    lock: /^Not locked on this computer/,
    alert: 'CodingFlowNode itself was changed: rules.mjs, a.mjs, b.mjs and 1 more. Agents get no answers',
  },
])
  test(`the owner sees that CodingFlowNode is ${alert ? 'changed' : 'locked'}`, async ({ page }) => {
    const sessions = [{ id: 's1', title: 'codex', stopped: { engine: 1 } }]
    const text = JSON.stringify({ ...plan, sessions })
    const project = { name: 'store.project.json', text, updated: 1, engine }
    await page.addInitScript((project) => {
      const meta = { project: 'store', nodes: 1, edges: 0, planned: 0, revision: 'r', kinds: [], coverage: {} }
      const map = { id: 'm', name: 'store.cfn', meta, audit: 'verified', follows: true, version: 1 }
      const desktop = {
        subscribe: (tell: (event: object) => void) => (setTimeout(() => tell({ map, project })), () => {}),
        query: () => new Promise(() => {}),
        cancel: async () => {},
      }
      Object.assign(window, { desktop })
    }, project)
    await page.goto('/')
    await page.getByRole('button', { name: 'Project', exact: true }).click()
    await expect(page.locator('.effect')).toContainText('stopped 1 time, because CodingFlowNode was changed')
    await menu(page, 'Rules').click()
    await expect(page.locator('.protection')).toHaveText(lock)
    await expect(page.getByRole('alert')).toHaveCount(alert ? 1 : 0)
    if (alert) await expect(page.getByRole('alert')).toContainText(alert)
  })
