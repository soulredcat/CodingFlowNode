import { test, expect, type Page } from '@playwright/test'

const node = (id: string, type: string, parent?: string) => ({ id, label: id, type, ...(parent && { parent }) })
const map = {
  version: 1,
  project: 'store',
  nodes: [
    ...['shop', 'db'].map((id) => node(id, 'folder')),
    ...['shop', 'db'].map((id) => node(id + '/a', 'file', id)),
  ],
  edges: [{ from: 'shop/a', to: 'db/a', type: 'calls' }],
}
const minutes = (count: number) => new Date(Date.now() - 86400000 + count * 60000).toISOString()
const plan = {
  version: 1,
  project: 'Store',
  goals: [{ id: 'g', title: 'Sell' }],
  architecture: [
    { id: 'b1', title: 'No tables in the shop', from: 'shop', to: 'db' },
    { id: 'b2', title: 'No shop in the tables', from: 'db', to: 'shop' },
  ],
  tasks: [
    { id: 't1', title: 'Add', status: 'done', claimed_at: minutes(0), done_at: minutes(4) },
    { id: 't2', title: 'Pay', status: 'done', claimed_at: minutes(0), done_at: minutes(12) },
    { id: 't3', title: 'Pack', status: 'done', claimed_at: minutes(0), done_at: minutes(900) },
    { id: 't4', title: 'Old', status: 'done', done_at: '2020-01-01T00:00:00Z' },
  ],
  notes: [{ id: 'n', title: 'By time', kind: 'tried' }],
  evidence: [{ id: 'e', title: 'npm test', result: 'failed', tasks: ['t1'] }],
  sessions: [
    {
      id: 's1',
      title: 'Codex',
      text: 'Did it',
      ended_at: minutes(20),
      answers: 8,
      size: 40000,
      stopped: { proof: 2, early: 1 },
    },
    {
      id: 's2',
      title: 'Claude',
      ended_at: minutes(30),
      answers: 2,
      size: 8000,
      stopped: { proof: 1, duplicate: 1, boundary: 1, owner: 1 },
    },
    { id: 's3', title: 'Gemini' },
  ],
}

async function start(page: Page, project: object) {
  await page.goto('/')
  const file = (name: string, data: object) => ({
    name,
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(data)),
  })
  await page
    .locator('input[type=file]')
    .setInputFiles([file('store.json', map), file('store.project.json', project)])
  await page.getByRole('button', { name: 'Project', exact: true }).click()
}

test('the overview shows what the plan was good for', async ({ page }) => {
  await start(page, plan)
  const results = page.locator('.effect dd')
  await expect(results).toHaveText([
    /^about 1,200 for each answer to an agent · about \d+ for the whole plan$/,
    '1 duplicate refused · 1 failed attempt on record',
    '1 of 2 sessions left a summary for the next one',
    '3 unfinished results refused · 1 failed check on record',
    '1 early start refused · 1 change refused by a rule',
    'half of the latest tasks took up to 12 minutes · 3 tasks done in seven days',
    '1 of 2 boundaries kept on the map · 1 new break refused',
  ])
})

test('without numbers the overview promises nothing', async ({ page }) => {
  await start(page, { version: 1, project: 'Store', sessions: [{ id: 's', title: 'Codex' }] })
  await expect(page.locator('.effect dd')).toHaveText([
    'Nothing measured yet',
    'No duplicates so far',
    'No session has ended yet',
    'Nothing had to be refused',
    'Nobody tried to pass a gate or a rule',
    'No claimed task is done yet',
    'No boundary says which part must not use another',
  ])
  await start(page, { version: 1, project: 'Store', goals: [{ id: 'g', title: 'Sell' }] })
  await expect(page.locator('.overview')).toBeVisible()
  await expect(page.locator('.effect')).toHaveCount(0)
})
