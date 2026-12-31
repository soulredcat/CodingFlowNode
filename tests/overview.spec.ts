import { test, expect, type Page } from '@playwright/test'

const item = (id: string, type: string, parent?: string) => ({ id, label: id, type, parent })
const call = (from: string, to: string, evidence = 'exact') => ({ from, to, type: 'calls', evidence })
const nested = {
  version: 1,
  project: 'nested',
  nodes: [
    item('src', 'folder'),
    item('a.rs', 'file', 'src'),
    item('b.rs', 'file', 'src'),
    item('idle.rs', 'file', 'src'),
    item('a1', 'function', 'a.rs'),
    item('a2', 'function', 'a.rs'),
    item('inner', 'function', 'a2'),
    item('b1', 'function', 'b.rs'),
    item('tests', 'folder'),
    item('check', 'function', 'tests'),
  ],
  edges: [
    call('a1', 'a2'),
    call('a1', 'b1'),
    call('inner', 'b1', 'inferred'),
    call('check', 'a1'),
    call('b1', 'b1'),
  ],
}
async function open(page: Page, map: unknown = nested) {
  await page.goto('/')
  await page.locator('input[type=file]').setInputFiles({
    name: 'nested.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(map)),
  })
}
const names = (page: Page) => page.locator('.card strong')
const card = (page: Page, name: string) =>
  page.locator('.card').filter({ has: page.getByText(name, { exact: true }) })
const left = async (page: Page, name: string) => (await card(page, name).boundingBox())!.x

test('a map without an entry point starts with the whole project', async ({ page }) => {
  await open(page)
  await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible()
  await expect(page.locator('.symbol h2')).toHaveText('nested')
  await expect(names(page)).toHaveText(['tests', 'src'])
  await expect(page.getByText('2 symbols · 1 link', { exact: true })).toBeVisible()
})

test('folders and files show their contents with combined links', async ({ page }) => {
  await open(page)
  await card(page, 'src').click()
  await expect(page.locator('.symbol h2')).toHaveText('src')
  await expect(card(page, 'src')).toHaveCount(0)
  await expect(page.getByText('3 symbols · 3 links · 1 without links')).toBeVisible()
  await expect(page.locator('.react-flow__edge').filter({ hasText: '×2' })).toBeVisible()
  expect(await left(page, 'tests')).toBeLessThan(await left(page, 'a.rs'))
  expect(await left(page, 'a.rs')).toBeLessThan(await left(page, 'b.rs'))
  await expect(page.locator('.related').filter({ hasText: 'Used by' }).locator('b')).toHaveText(['tests'])

  await card(page, 'a.rs').click()
  await expect(names(page)).toHaveCount(4)
  await expect(page.locator('.related').filter({ hasText: /^Uses/ }).locator('b')).toHaveText(['b.rs'])
  await page.getByText('Go to parent').click()
  await expect(names(page)).toHaveCount(3)
  await page.getByText('Project overview', { exact: true }).click()
  await expect(names(page)).toHaveText(['tests', 'src'])
  await page.getByTitle('Back').click()
  await expect(names(page)).toHaveCount(3)
})

test('impact of a file lists the callers of everything inside it', async ({ page }) => {
  await open(page)
  await card(page, 'src').click()
  await card(page, 'b.rs').click()
  await page.getByRole('button', { name: 'Potential impact' }).click()
  await expect(page.locator('.table-area td button')).toHaveText(['a1', 'inner', 'check'])
  await expect(page.getByText('3 potential callers loaded')).toBeVisible()
  await page.getByRole('button', { name: 'Show on map' }).click()
  await expect(names(page)).toHaveCount(4)
  await expect(page.locator('.react-flow__edge')).toHaveCount(3)
})

test('contents without links are listed instead of an empty map', async ({ page }) => {
  await open(page, { ...nested, edges: [] })
  await card(page, 'src').click()
  await expect(names(page)).toHaveText(['a.rs', 'b.rs', 'idle.rs'])
  await expect(page.getByText('No links between these parts for the current filters.')).toBeVisible()
})

test('names stay readable on a small map', async ({ page }) => {
  const names = ['loadPriceHistoryFromArchive()', 'save()', 'std::fs::File::open()']
  const nodes = Array.from({ length: 30 }, (_, i) => item(names[i] ?? 'step' + i + '()', 'function'))
  const edges = nodes.slice(1).map((node) => call(nodes[0].id, node.id))
  await open(page, {
    version: 1,
    project: 'wide',
    nodes: [{ ...nodes[0], tags: ['entry'] }, ...nodes.slice(1)],
    edges,
  })
  const small = page.locator('.card').filter({ hasText: 'save()' })
  await expect(page.locator('.graph')).toHaveAttribute('data-far', 'true')
  await expect(small.locator('span')).toBeHidden()
  const shown = await page.locator('.card strong').evaluateAll((list) =>
    list.map((name) => {
      const scale = name.closest('.card')!.getBoundingClientRect().width / 244
      return {
        size: parseFloat(getComputedStyle(name).fontSize) * scale,
        text: (name as HTMLElement).innerText.replace(/\s/g, ''),
        cut: name.scrollHeight > name.clientHeight + 4 || name.scrollWidth > name.clientWidth + 1,
      }
    })
  )
  expect(shown).toHaveLength(30)
  expect(shown.filter(({ cut }) => cut)).toEqual([])
  expect(shown.find(({ text }) => text === 'File::open()')!.size).toBeGreaterThan(7.5)
  expect(shown.find(({ text }) => text === 'save()')!.size).toBeGreaterThan(9)
  expect(shown.map(({ text }) => text)).toContain(names[0])

  for (let i = 0; i < 12 && (await page.locator('.graph').getAttribute('data-far')) === 'true'; i++)
    await page.getByTitle('Zoom in').click()
  await expect(small.locator('span')).toBeVisible()
  await expect(page.locator('.card').filter({ hasText: 'File::open()' })).toHaveText(/std::fs::File::open\(\)/)
})
