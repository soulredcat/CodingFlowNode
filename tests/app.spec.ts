import { test, expect, type Page } from '@playwright/test'

const node = (id: string, parent?: string) => ({ id, label: id + '()', type: 'function', parent })
const link = (from: string, to: string, evidence = 'exact') => ({ from, to, evidence, type: 'calls' })
const map = {
  project: 'synthetic',
  version: 1,
  nodes: [
    { ...node('start'), tags: ['entry'] },
    node('middle'),
    node('finish'),
    { ...node('later'), status: 'planned' },
  ],
  edges: [link('start', 'middle'), link('middle', 'finish', 'inferred'), link('later', 'finish')],
}
async function open(page: Page, data: unknown) {
  await page.locator('input[type=file]').setInputFiles({
    name: 'test.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(data)),
  })
}
test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Open a code map' })).toBeVisible()
})
test('trace, inspect evidence, view impact, filter and go back', async ({ page }) => {
  await open(page, map)
  await expect(page.locator('.card')).toHaveCount(2)
  await page.getByText('Trace path', { exact: true }).click()
  await page.locator('dialog input').fill('finish')
  await page.locator('.matches button').filter({ hasText: 'finish()' }).click()
  await expect(page.locator('.card')).toHaveCount(3)
  await expect(page.locator('.react-flow__edge')).toHaveCount(2)
  await expect(page.locator('.timeline')).toContainText('Inferred')
  await page.locator('.timeline button').last().click()
  await page.getByText('Potential impact', { exact: true }).click()
  await expect(page.locator('tbody tr:has(td)')).toHaveCount(2)
  await page.getByText('Filters', { exact: true }).click()
  await page.getByLabel('Recorded evidence only').check()
  await page.getByText('Apply filters').click()
  await expect(page.locator('tbody tr:has(td)')).toHaveCount(0)
  await page.getByTitle('Back', { exact: true }).click()
  await expect(page.locator('tbody tr:has(td)')).toHaveCount(2)
})
test('retains the valid session after a failed load and never renders markup', async ({ page }) => {
  await open(page, { ...map, nodes: [{ ...node('safe'), label: '<img src=x onerror=alert(1)>' }], edges: [] })
  await expect(page.locator('.card')).toContainText('<img')
  await expect(page.locator('img')).toHaveCount(0)
  await open(page, { ...map, nodes: [node('a', 'b'), node('b', 'a')] })
  await expect(page.getByRole('alert')).toContainText('cycle')
  await expect(page.locator('.card')).toContainText('<img')
})
test('keyboard search, theme, planned scope, pin and table remain accessible', async ({ page }) => {
  await open(page, map)
  await page.getByTitle('Light theme').click()
  await page.getByText('Include planned', { exact: false }).click()
  await page.keyboard.press('Control+k')
  await page.locator('dialog input').fill('later')
  await expect(page.locator('.matches button')).toHaveCount(1)
  await page.keyboard.press('Enter')
  await expect(page.locator('.symbol h2')).toHaveText('later()')
  await page.getByTitle('Pin symbol').click()
  await page.getByText('Table', { exact: true }).click()
  await expect(page.locator('.table-area')).toContainText('finish()')
  await expect(page.getByTitle('Unpin')).toBeVisible()
})

test('same names expose their file and stale results cannot be selected', async ({ page }) => {
  await open(page, {
    ...map,
    nodes: [
      { ...node('first'), label: 'main()', file: 'one.rs' },
      { ...node('second'), label: 'main()', file: 'two.rs' },
      { ...node('third'), label: 'helper()', file: 'two.rs' },
    ],
    edges: [link('second', 'third')],
  })
  await expect(page.locator('.symbol h2')).toBeVisible()
  await page.keyboard.press('Control+k')
  await page.locator('dialog input').fill('main()')
  await page.locator('.matches button').filter({ hasText: 'two.rs' }).click()
  await expect(page.locator('.symbol h2')).toHaveText('main()')
  await page.getByText('Trace path', { exact: true }).click()
  await page.locator('dialog input').fill('helper()')
  await page.locator('.matches button').filter({ hasText: 'two.rs' }).click()
  await expect(page.locator('.timeline button b')).toHaveText(['main()', 'helper()'])
})

test('parent navigation works through nested directories', async ({ page }) => {
  const nodes = Array.from({ length: 90 }, (_, i) => ({
    id: String(i),
    label: 'dir-' + i,
    type: 'folder',
    ...(i ? { parent: String(i - 1) } : {}),
  }))
  await open(page, { ...map, nodes, edges: [] })
  await expect(page.locator('.symbol h2')).toBeVisible()
  await page.keyboard.press('Control+k')
  await page.locator('dialog input').fill('dir-89')
  await page.locator('.matches button').filter({ hasText: 'dir-89' }).click()
  await expect(page.locator('.symbol h2')).toHaveText('dir-89')
  await expect(page.getByRole('treeitem', { selected: true })).toHaveAttribute('aria-level', '90')
  await page.getByText('Go to parent').click()
  await expect(page.locator('.symbol h2')).toHaveText('dir-88')
})

test('call tree follows branches past three steps and distinguishes recursion and partial leaves', async ({
  page,
}) => {
  const nodes = Array.from({ length: 8 }, (_, i) => ({
    ...node(String(i)),
    file: 'module' + i + '.rs',
    label: 'run()',
    line: i + 1,
    summary: 'Handles command ' + i,
    tags: i ? [] : ['entry'],
  }))
  const edges = nodes.slice(1).map((item, i) => ({
    ...link(nodes[i].id, item.id, 'inferred'),
    label: 'Branch ' + (i + 1),
  }))
  await open(page, { ...map, nodes, edges: [...edges, link('6', '1')] })
  await page.getByRole('button', { name: 'Call tree' }).click()
  const dialog = page.getByRole('dialog', { name: 'Call tree' })
  for (let i = 1; i <= 7; i++) {
    await dialog
      .locator('.call-next')
      .filter({ hasText: 'Branch ' + i })
      .click()
    await expect(dialog.locator('.call-detail')).toContainText('Handles command ' + i)
    await expect(dialog.locator('[aria-current=step]')).toContainText('module' + i + '.rs:' + (i + 1))
  }
  await expect(dialog).toContainText('Other calls may exist')
  await dialog.getByTitle('Back one call').click()
  await dialog.getByText('Cycle to step 2', { exact: false }).click()
  await expect(dialog.locator('.call-trail button')).toHaveCount(2)
  await dialog.getByText('Focus on map').click()
  await expect(dialog).toHaveCount(0)
  await expect(page.locator('.symbol')).toContainText('module1.rs:2')
})

test('call sites remain separate and paginated, escape returns to the map', async ({ page }) => {
  await open(page, {
    ...map,
    edges: Array.from({ length: 68 }, (_, i) => ({ ...link('start', 'finish'), label: 'Site ' + (i + 1) })),
  })
  await page.getByRole('button', { name: 'Call tree' }).click()
  const dialog = page.getByRole('dialog', { name: 'Call tree' })
  await dialog.getByText('Load more calls').click()
  await expect(dialog.locator('.call-next')).toHaveCount(68)
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(page.locator('.symbol h2')).toHaveText('start()')
})
