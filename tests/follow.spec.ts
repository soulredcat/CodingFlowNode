import { test, expect, type Page } from '@playwright/test'

type Item = { id: string; type: string; parent?: string; tags?: string[] }
type Project = { nodes: Item[]; edges: [string, string][] }
const files = ['src', 'src/main.rs', 'src/price.rs', 'src/store.rs']
const base: Project = {
  nodes: [
    ...files.map((id, i) => ({ id, type: i ? 'file' : 'folder', parent: i ? 'src' : undefined })),
    { id: 'main()', type: 'function', parent: 'src/main.rs', tags: ['entry'] },
    { id: 'price()', type: 'function', parent: 'src/price.rs' },
    { id: 'save()', type: 'function', parent: 'src/store.rs' },
  ],
  edges: [
    ['main()', 'price()'],
    ['main()', 'save()'],
  ],
}
const plus = ({ nodes, edges }: Project, id: string, parent: string, from: string): Project => ({
  nodes: [...nodes, { id, type: 'function', parent }],
  edges: [...edges, [from, id]],
})

// Write a version of the file the way another program would.
const write = (page: Page, project: Project | string) =>
  page.evaluate(
    (text) => {
      const shared = window as unknown as { file: File; clock?: number }
      shared.clock = (shared.clock ?? 0) + 1000
      shared.file = new File([text], 'live.json', { lastModified: shared.clock })
    },
    typeof project === 'string'
      ? project
      : JSON.stringify({
          version: 1,
          project: 'live',
          nodes: project.nodes.map((n) => ({ label: n.id.split('/').at(-1), ...n })),
          edges: project.edges.map(([from, to]) => ({ from, to, type: 'calls', evidence: 'exact' })),
        })
  )

async function start(page: Page, project = base) {
  await page.addInitScript(() => {
    const handle = { getFile: async () => (window as unknown as { file: File }).file }
    Object.assign(window, { showOpenFilePicker: async () => [handle] })
  })
  await page.goto('/')
  await write(page, project)
  await page.getByRole('button', { name: 'Open file' }).click()
  await expect(page.locator('.card')).toHaveCount(3)
}
const updated = (page: Page) => page.getByRole('status').filter({ hasText: 'Updated' })
const card = (page: Page, name: string) => page.locator('.card').filter({ hasText: name })
const zoom = (page: Page) => page.locator('.zoom span').textContent()

test('a new version of the file appears without losing the place', async ({ page }) => {
  await start(page)
  await expect(updated(page)).toHaveCount(0)
  // Move away from the first view and leave traces everywhere: history, pin, zoom, folded group, closed panel.
  await card(page, 'price()').click()
  await page.getByRole('button', { name: 'Pin', exact: true }).click()
  await page.getByTitle('Back').click()
  await page.getByRole('group', { name: 'store.rs' }).getByRole('button').click()
  await expect(page.locator('.card.folded')).toHaveCount(1)
  await page.getByTitle('Zoom out').click()
  await page.waitForTimeout(400)
  const [scale, place] = [await zoom(page), await card(page, 'main()').boundingBox()]
  const rows = await page.locator('.branch').count()

  await write(page, plus(plus(base, 'retry()', 'src/price.rs', 'main()'), 'log()', 'src/main.rs', 'main()'))
  await expect(updated(page)).toBeVisible()
  await expect(card(page, 'retry()')).toHaveAttribute('data-fresh', 'true')
  await expect(card(page, 'log()')).toHaveAttribute('aria-label', /New/)
  await expect(card(page, 'price()')).not.toHaveAttribute('data-fresh')
  // The focus keeps its place on screen although the layout around it changed.
  expect(await zoom(page)).toBe(scale)
  const now = await card(page, 'main()').boundingBox()
  expect(Math.abs(now!.x - place!.x)).toBeLessThan(1.5)
  expect(Math.abs(now!.y - place!.y)).toBeLessThan(1.5)
  await expect(page.locator('.card.folded')).toHaveCount(1)
  await expect(page.locator('.tree .entry').filter({ hasText: 'price()' })).toHaveCount(1)
  // Both open files list their new function as well.
  await expect(page.locator('.branch')).toHaveCount(rows + 2)
  await expect(page.locator('.branch').filter({ hasText: /log|retry/ })).toHaveCount(2)
  await expect(page.locator('footer')).toContainText('9 symbols')
  await page.getByTitle('Forward').click()
  await expect(page.locator('.symbol h2, .inspector h2').first()).toBeVisible()
  await expect(card(page, 'price()')).toHaveAttribute('aria-current', 'true')
  await expect(card(page, 'retry()')).toHaveCount(0)
  await page.getByTitle('Back').click()
  // The mark belongs to the moment of the change.
  await expect(card(page, 'retry()')).not.toHaveAttribute('data-fresh')
})

test('a map that filled the window fills it again', async ({ page }) => {
  await start(page)
  await page.waitForTimeout(300)
  let grown = base
  for (let i = 0; i < 14; i++) grown = plus(grown, 'step' + i + '()', 'src/price.rs', 'main()')
  await write(page, grown)
  await expect(page.locator('.card')).toHaveCount(17)
  await page.waitForTimeout(200)
  const outside = await page.evaluate(() => {
    const stage = document.querySelector('.graph')!.getBoundingClientRect()
    const cards = Array.from(document.querySelectorAll('.card'), (item) => item.getBoundingClientRect())
    return cards.filter((box) => box.top < stage.top || box.bottom > stage.bottom || box.right > stage.right)
      .length
  })
  expect(outside).toBe(0)
})

test('the part around a removed symbol takes its place', async ({ page }) => {
  await start(page)
  await card(page, 'price()').click()
  await expect(card(page, 'price()')).toHaveAttribute('aria-current', 'true')
  await write(page, {
    nodes: base.nodes
      .filter((n) => n.id !== 'price()')
      .concat({ id: 'quote()', type: 'function', parent: files[2] }),
    edges: [
      ['main()', 'quote()'],
      ['main()', 'save()'],
    ],
  })
  await expect(page.getByText('price() is no longer in the map.')).toBeVisible()
  await expect(page.locator('.heading')).toContainText('price.rs')
  await expect(card(page, 'quote()')).toBeVisible()
  await expect(page.getByText('Symbol unavailable')).toHaveCount(0)
  await expect(page.getByText('Could not reveal')).toHaveCount(0)
  // Without its file, the search continues upwards until something is left.
  await write(page, { nodes: base.nodes.filter((n) => !/price/.test(n.id)), edges: [['main()', 'save()']] })
  await expect(page.getByText('price.rs is no longer in the map.')).toBeVisible()
  await expect(page.locator('.heading')).toContainText('src')
  await page.getByTitle('Back').click()
  await expect(card(page, 'main()')).toHaveAttribute('aria-current', 'true')
  await expect(page.getByText('no longer in the map')).toHaveCount(0)
})

test('a symbol that disappears with its file leads to the folder', async ({ page }) => {
  await start(page)
  await card(page, 'price()').click()
  await expect(card(page, 'price()')).toHaveAttribute('aria-current', 'true')
  await write(page, { nodes: base.nodes.filter((n) => !/price/.test(n.id)), edges: [['main()', 'save()']] })
  await expect(page.getByText('price() is no longer in the map.')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'src', exact: true })).toBeVisible()
})

test('a broken version leaves the last one open', async ({ page }) => {
  await start(page)
  await write(page, '{"version": 1, "project": "live", "nodes": [')
  await expect(page.getByRole('alert')).toContainText('The new version could not be read.')
  await expect(page.locator('.card')).toHaveCount(3)
  await card(page, 'save()').click()
  await expect(card(page, 'save()')).toHaveAttribute('aria-current', 'true')
  await write(page, plus(base, 'close()', 'src/store.rs', 'save()'))
  await expect(card(page, 'close()')).toHaveAttribute('data-fresh', 'true')
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('the full map shows new symbols in place', async ({ page }) => {
  await start(page)
  await page.getByRole('button', { name: 'Full map' }).click()
  const full = page.locator('.full')
  await expect(full).toHaveAttribute('data-links', '2')
  await page.getByTitle('Zoom in').click()
  await page.waitForTimeout(400)
  const scale = await zoom(page)
  await write(page, plus(base, 'close()', 'src/store.rs', 'save()'))
  await expect(full).toHaveAttribute('data-links', '3')
  await expect(full).toHaveAttribute('data-fresh', '1')
  expect(await zoom(page)).toBe(scale)
})

test('another file ends following the first one', async ({ page }) => {
  await start(page)
  await page.locator('input[type=file]').setInputFiles({
    name: 'other.json',
    mimeType: 'application/json',
    buffer: Buffer.from(
      '{"version":1,"project":"other","nodes":[{"id":"a","label":"alone()","type":"function"}],"edges":[]}'
    ),
  })
  await expect(page.locator('footer')).toContainText('1 symbol')
  await write(page, plus(base, 'close()', 'src/store.rs', 'save()'))
  await page.waitForTimeout(2200)
  await expect(page.locator('footer')).toContainText('1 symbol')
  await page.getByRole('button', { name: 'other.json' }).click()
  await expect(page.getByText('This map does not follow its file.')).toBeVisible()
})
