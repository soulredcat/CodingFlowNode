import { test, expect, type Page } from '@playwright/test'
import { proof } from './agent.mjs'
import { sealOf } from '../desktop/bridge/project/seal.mjs'

const map = { version: 1, project: 'store', nodes: [{ id: 'shop', label: 'shop', type: 'folder' }], edges: [] }
const gate = (fields: object) => {
  const entry = { id: '', title: '', by: 'codex', ...fields }
  return { ...entry, seal: sealOf('gates', entry) }
}
const plan = {
  version: 1,
  project: 'Store',
  goals: [{ id: 'goal1', title: 'Sell' }],
  tasks: [
    { id: 't1', title: 'Add up', status: 'done', agent: 'codex' },
    { id: 't2', title: 'Promised', status: 'done', agent: 'codex' },
  ],
  gates: [
    gate({ id: 'g1', title: 'Tests', check: 'npm test', tasks: ['t1'] }),
    gate({ id: 'g2', title: 'Readable', tasks: ['t1'] }),
    { ...gate({ id: 'g3', title: 'Fast', tasks: ['t9'], proof: 'owner' }), title: 'Fast enough' },
  ],
  evidence: [
    proof({ id: 'e1', title: 'npm test ended well', gate: 'g1', tasks: ['t1'], source: 'run', by: 'codex' }),
    proof({ id: 'e2', title: 'Looks right', gate: 'g2', tasks: ['t1'], by: 'codex' }),
    proof({ id: 'e3', title: 'Read it twice', gate: 'g2', tasks: ['t1'], by: 'claude' }),
    proof({ id: 'e4', title: 'Yes', tasks: ['t1'], source: 'owner', by: 'owner' }),
    { id: 'e5', title: 'Believe me', result: 'passed', tasks: ['t2'], source: 'owner' },
  ],
  proposals: [
    {
      id: 'p1',
      title: 'Run all tests',
      text: 'The short run misses the shop.',
      part: 'gates',
      entry: 'g1',
      change: { check: 'npm run all' },
    },
    {
      id: 'p2',
      title: 'No longer needed',
      text: 'Old',
      part: 'gates',
      entry: 'g2',
      removes: true,
      status: 'declined',
    },
  ],
  agents: [
    { id: 'codex', title: 'Codex' },
    { id: 'claude', title: 'Claude' },
  ],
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

test('every result says where it comes from', async ({ page }) => {
  await start(page)
  await menu(page, 'Evidence').click()
  const line = (title: string) => page.locator('.list .line', { hasText: title })
  await expect(line('npm test ended well')).toContainText('Command was run')
  await expect(line('Looks right')).toContainText('Said by its own agent')
  await expect(line('Read it twice')).toContainText('Seen by another agent')
  await expect(line('Yes')).toContainText('Confirmed by the owner')
  // Somebody wrote this into the file, whatever it says about itself.
  await expect(line('Believe me')).toContainText('Unknown source')
  await line('Believe me').click()
  const details = page.locator('.inspector')
  await expect(details).toContainText('does not count as passed')
  await details.getByRole('button', { name: 'Promised' }).click()
  await expect(details).toContainText('Reported as done, but: Its evidence was not written by the tools')
  await menu(page, 'Tasks').click()
  await page.locator('.task', { hasText: 'Add up' }).click()
  await expect(details).toContainText('Done, with passed evidence.')
})

test('gates and proposals show what the owner decides', async ({ page }) => {
  await start(page)
  await expect(page.locator('.overview')).toContainText('Changed by hand. The owner has to confirm it')
  await menu(page, 'Gates').click()
  const details = page.locator('.inspector')
  await page.locator('.line', { hasText: 'Tests' }).click()
  await expect(details).toContainText('Its command, when cfn-mcp --check runs it')
  await page.locator('.line', { hasText: 'Readable' }).click()
  await expect(details).toContainText('Passed evidence from another agent or the owner.')
  await page.locator('.line', { hasText: 'Fast enough' }).click()
  await expect(details).toContainText('Changed by hand. The owner has to confirm it.')
  await menu(page, 'Proposals').click()
  await page.locator('.line', { hasText: 'Run all tests' }).click()
  await expect(details.locator('.change dd')).toHaveText(['npm test', 'npm run all'])
  await expect(details).toContainText('decides in a terminal with cfn-mcp --review')
  await details.getByRole('button', { name: 'Tests' }).click()
  await expect(details.locator('h2.title')).toHaveText('Tests')
})
