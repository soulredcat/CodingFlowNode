import { test, expect, type Page } from '@playwright/test'

type Call = { from: string; to: string; evidence?: string }
const call = (from: string, to: string, evidence = 'exact'): Call => ({ from, to, evidence })

async function open(page: Page, edges: Call[]) {
  const ids = [...new Set(edges.flatMap(({ from, to }) => [to, from]))]
  const project = {
    version: 1,
    project: 'impact',
    nodes: ids.map((id, i) => ({
      id,
      label: id,
      type: 'function',
      file: 'src/' + id + '.rs',
      tags: i ? [] : ['entry'],
    })),
    edges: edges.map((edge) => ({ type: 'calls', ...edge })),
  }
  await page.goto('/')
  await page.locator('input[type=file]').setInputFiles({
    name: 'impact.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(project)),
  })
  await expect(page.locator('.card').first()).toBeVisible()
  await page.getByRole('button', { name: 'Potential impact' }).click()
}
const rows = (page: Page) => page.locator('tbody tr:has(td)')
const names = (page: Page) => page.locator('.table-area td button')
const groups = (page: Page) => page.locator('tbody th')
const summary = (page: Page) => page.locator('.settings small')

test('every caller is listed however far away it is', async ({ page }) => {
  const chain = Array.from({ length: 9 }, (_, i) => call('step' + (i + 1), i ? 'step' + i : 'save'))
  await open(page, [...chain, call('other', 'save'), call('save', 'later')])
  await expect(page.getByLabel('Distance')).toHaveValue('0')
  await expect(names(page)).toHaveText(['other', ...chain.map(({ from }) => from)])
  await expect(groups(page)).toHaveCount(9)
  await expect(groups(page).first()).toHaveText('Direct · 1 step2 callers')
  await expect(groups(page).last()).toHaveText('Upstream · 9 steps1 caller')
  await expect(summary(page)).toHaveText('10 callers, up to 9 steps away')

  // The whole way back is shown, also for the last one.
  await names(page).last().click()
  await expect(page.locator('.timeline button')).toHaveCount(10)
  await expect(page.locator('.timeline')).toContainText('9 steps')
  await page.getByLabel('Distance').selectOption('Up to 2 steps')
  await expect(names(page)).toHaveText(['other', 'step1', 'step2'])
  await expect(summary(page)).toHaveText('3 callers, up to 2 steps away')
  await page.getByTitle('Back', { exact: true }).click()
  await expect(rows(page)).toHaveCount(10)

  await names(page).last().click()
  await page.getByRole('button', { name: 'Show on map' }).click()
  await expect(page.locator('.card')).toHaveCount(11)
})

test('a long list loads in parts and keeps its place', async ({ page }) => {
  const direct = Array.from({ length: 700 }, (_, i) => call('call' + String(i).padStart(3, '0'), 'save'))
  const second = direct.slice(0, 600).map(({ from }) => call('far' + from.slice(4), from))
  await open(page, [...direct, ...second])
  await expect(summary(page)).toHaveText('1,300 callers, up to 2 steps away')
  await expect(rows(page)).toHaveCount(499)
  await expect(groups(page)).toHaveText(['Direct · 1 step700 callers'])
  await expect(page.getByText('499 of 1,300 potential callers loaded')).toBeVisible()
  const more = page.locator('.table-area').getByRole('button', { name: 'Load more' })
  await more.scrollIntoViewIfNeeded()
  const top = await page.locator('.table-area').evaluate((area) => area.scrollTop)
  expect(top).toBeGreaterThan(1000)
  await more.click()
  await expect(rows(page)).toHaveCount(999)
  expect(await page.locator('.table-area').evaluate((area) => area.scrollTop)).toBe(top)
  // More of the same version is not marked as new.
  await expect(page.locator('tr[data-fresh]')).toHaveCount(0)
  await more.click()
  await expect(rows(page)).toHaveCount(1300)
  await expect(more).toHaveCount(0)
  await expect(page.getByText('1,300 potential callers loaded')).toBeVisible()
  await expect(groups(page)).toHaveText(['Direct · 1 step700 callers', 'Upstream · 2 steps600 callers'])
  await page.getByLabel('Filter loaded results').fill('far599')
  await names(page).click()
  await expect(page.locator('.timeline button')).toHaveText([/far599/, /call599/, /save/])
  await page.getByRole('button', { name: 'Show on map' }).click()
  await expect(page.locator('.card')).toHaveCount(40)
})

test('the most certain of the shortest ways counts', async ({ page }) => {
  await open(page, [
    call('guess', 'save', 'inferred'),
    call('known', 'save'),
    call('main', 'guess'),
    call('main', 'known'),
    call('plain', 'known', ''),
    call('maybe', 'guess'),
  ])
  const evidence = async (name: string) =>
    (await rows(page).filter({ hasText: name }).first().locator('.badge').textContent())!.replace('≈', '').trim()
  expect(await evidence('guess')).toBe('Inferred')
  expect(await evidence('main')).toBe('Recorded')
  expect(await evidence('plain')).toBe('Unspecified')
  expect(await evidence('maybe')).toBe('Inferred')
  await names(page).filter({ hasText: 'main' }).click()
  await expect(page.locator('.timeline button')).toHaveText([/main.*Recorded/, /known.*Recorded/, /save/])
})

test('a cycle in a large result is found quickly', async ({ page }) => {
  const chain = Array.from({ length: 4000 }, (_, i) => call('s' + (i + 1), i ? 's' + i : 'save'))
  const start = Date.now()
  await open(page, [...chain, call('save', 's3')])
  await expect(page.locator('details')).toContainText('Cycle found in these results')
  await page.locator('summary').click()
  await expect(page.locator('details')).toContainText('save → s3 → s2 → s1 → save')
  expect(Date.now() - start).toBeLessThan(6000)
})
