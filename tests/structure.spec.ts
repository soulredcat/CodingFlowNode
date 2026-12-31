import { test, expect, type Page } from '@playwright/test'

const node = (id: string, type: string, parent?: string) => ({ id, label: id.split('/').at(-1)!, type, parent })
const files = Array.from({ length: 70 }, (_, i) => 'root/api/file' + String(i).padStart(2, '0') + '.ts')
const nodes = [
  node('root', 'folder'),
  node('root/web', 'folder', 'root'),
  node('root/api', 'folder', 'root'),
  node('root/api/deep', 'folder', 'root/api'),
  node('root/api/deep/er', 'folder', 'root/api/deep'),
  node('root/api/deep/er/end.ts', 'file', 'root/api/deep/er'),
  node('root/readme', 'file', 'root'),
  node('root/web/page.ts', 'file', 'root/web'),
  ...files.map((id) => node(id, 'file', 'root/api')),
  { ...node('show', 'function', 'root/web/page.ts'), tags: ['entry'] },
  node('last', 'function', files.at(-1)),
]
const map = {
  version: 1,
  project: 'store',
  nodes,
  edges: [{ from: 'show', to: 'last', type: 'calls', evidence: 'exact' }],
}
const plan = {
  version: 1,
  project: 'store',
  tasks: [{ id: 't1', title: 'Draw the page', status: 'doing', nodes: ['show'] }],
  nodes: [{ id: 'root/api', title: 'Answers every request' }],
}
const file = (name: string, content: unknown) => ({
  name,
  mimeType: 'application/json',
  buffer: Buffer.from(JSON.stringify(content)),
})
async function open(page: Page) {
  await page.goto('/')
  await page.locator('input[type=file]').setInputFiles([file('store.json', map), file('store.project.json', plan)])
  await page.locator('.graph .card').first().waitFor()
  await page.locator('.modes').getByRole('button', { name: 'Structure' }).click()
}
const plate = (page: Page, id: string) => page.locator('.plate').filter({ has: page.locator(`[data-id="${id}"]`) })
const label = (page: Page, id: string) => page.locator(`[data-id="${id}"]`)

test('folders come first, count what they hold and open level by level', async ({ page }) => {
  await open(page)
  // The way to the selected symbol is open.
  await expect(plate(page, 'show')).toHaveAttribute('aria-selected', 'true')
  await expect(plate(page, 'root')).toContainText('4 folders · 73 files · 2 symbols')
  await expect(plate(page, 'root/api')).toContainText('2 folders · 71 files · 1 symbol')
  await expect(label(page, 'root/api')).toHaveAttribute('title', /Answers every request/)
  await expect(plate(page, 'root/web').locator('.mark')).toHaveText('1')
  const order = await page
    .locator('.plate')
    .evaluateAll((all) =>
      all.filter((e) => e.getAttribute('aria-level') === '2').map((e) => e.querySelector('b')!.textContent)
    )
  expect(order).toEqual(['api', 'web', 'readme'])
  await label(page, 'root/api').click()
  await expect(plate(page, 'root/api/deep')).toBeVisible()
  await expect(page.locator('.inspector')).toContainText('root/api')
  // Large folders arrive in pages.
  await expect(plate(page, files.at(-1)!)).toHaveCount(0)
  await page.getByRole('button', { name: 'Show more' }).click()
  await expect(plate(page, files.at(-1)!)).toBeVisible()
  await page.getByRole('button', { name: 'Next level' }).click()
  await page.getByRole('button', { name: 'Next level' }).click()
  await expect(plate(page, 'root/api/deep/er/end.ts')).toBeVisible()
  // Another click on the selected folder closes it.
  await label(page, 'root/api').click()
  await expect(plate(page, 'root/api/deep')).toHaveCount(0)
  await page.getByTitle('Fold everything').click()
  await expect(page.locator('.plate')).toHaveCount(1)
})

test('the structure and the map share the selected part', async ({ page }) => {
  await open(page)
  await label(page, 'root/web/page.ts').click()
  await page.locator('.modes').getByRole('button', { name: 'Nodes' }).click()
  await expect(page.locator('.inspector')).toContainText('page.ts')
  // A symbol on a later page of its folder is found too.
  await page.keyboard.press('Control+k')
  await page.keyboard.type('last')
  await page.locator('.dialog').getByText('last').first().click()
  await page.locator('.modes').getByRole('button', { name: 'Structure' }).click()
  await expect(plate(page, 'last')).toBeInViewport()
  await expect(plate(page, 'last')).toHaveAttribute('aria-selected', 'true')
})

test('the arrow keys walk through the structure, and dragging moves it', async ({ page }) => {
  await open(page)
  await label(page, 'root').focus()
  await page.keyboard.press('ArrowRight')
  await expect(label(page, 'root/api')).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await expect(plate(page, 'root/api')).toHaveAttribute('aria-expanded', 'true')
  await page.keyboard.press('ArrowDown')
  await expect(label(page, 'root/api/deep')).toBeFocused()
  await page.keyboard.press('ArrowLeft')
  await expect(label(page, 'root/api')).toBeFocused()
  await page.keyboard.press('ArrowLeft')
  await expect(plate(page, 'root/api')).toHaveAttribute('aria-expanded', 'false')
  await page.keyboard.press('ArrowRight')
  await expect(plate(page, files[40])).toBeAttached()
  const field = page.locator('.structure')
  await field.evaluate((e) => e.scrollTo(0, 0))
  const box = (await field.boundingBox())!
  await page.mouse.move(box.x + 40, box.y + box.height - 120)
  await page.mouse.down()
  await page.mouse.move(box.x + 40, box.y + box.height - 320, { steps: 4 })
  await page.mouse.up()
  expect(await field.evaluate((e) => e.scrollTop)).toBe(200)
  await page.mouse.move(box.x + 40, box.y + 50)
  expect(await field.evaluate((e) => e.scrollTop)).toBe(200)
  await page.getByTitle('Smaller').click()
  await expect(page.getByTitle('Normal size')).toHaveText('80%')
})

test('a symbol hundreds of folders deep is found and shown', async ({ page }) => {
  const nested = Array.from({ length: 300 }, (_, i) => node('d' + i, 'folder', i ? 'd' + (i - 1) : undefined))
  const deepest = { ...node('end', 'function', 'd299'), tags: ['entry'] }
  await page.goto('/')
  await page
    .locator('input[type=file]')
    .setInputFiles(file('deep.json', { version: 1, project: 'deep', nodes: [...nested, deepest], edges: [] }))
  await page.locator('.graph .card').first().waitFor()
  await page.locator('.modes').getByRole('button', { name: 'Structure' }).click()
  await expect(plate(page, 'end')).toBeInViewport()
  await expect(plate(page, 'end')).toHaveAttribute('aria-level', '301')
  await expect(plate(page, 'd0')).toContainText('299 folders · 1 symbol')
})

test('the panel beside the map still shows every name', async ({ page }) => {
  await open(page)
  await page.locator('.modes').getByRole('button', { name: 'Nodes' }).click()
  const names = page.locator('.tree .branch .name')
  await expect(names.filter({ hasText: 'page.ts' })).toBeVisible()
  const widths = await names.evaluateAll((all) => all.map((e) => e.getBoundingClientRect().width))
  expect(Math.min(...widths)).toBeGreaterThan(60)
})
