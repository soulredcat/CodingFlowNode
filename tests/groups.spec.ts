import { test, expect, type Page } from '@playwright/test'

type Item = { id: string; parent?: string; group?: string; type?: string; tags?: string[] }
const symbol = (item: Item) => ({ label: item.id, type: 'function', ...item })
const call = (from: string, to: string) => ({ from, to, type: 'calls', evidence: 'exact' })

async function open(page: Page, items: Item[], edges: ReturnType<typeof call>[]) {
  await page.goto('/')
  await page.locator('input[type=file]').setInputFiles({
    name: 'groups.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ version: 1, project: 'groups', nodes: items.map(symbol), edges })),
  })
}
const area = (page: Page, name: string) => page.getByRole('group', { name, exact: true })
const fold = (page: Page, name: string) => page.getByRole('button', { name: 'Fold ' + name, exact: true })
const unfold = (page: Page, name: string) => page.getByRole('button', { name: 'Open ' + name, exact: true })

// Areas may only nest. Cards stay whole, and links never run through a card or a title.
const problems = (page: Page) =>
  page.evaluate(() => {
    const boxes = (selector: string) =>
      Array.from(document.querySelectorAll(selector), (element) => element.getBoundingClientRect())
    const areas = boxes('.area')
    const cards = boxes('.card')
    const titles = boxes('.area > button')
    const touches = (a: DOMRect, b: DOMRect) =>
      a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5
    const inside = (a: DOMRect, b: DOMRect) =>
      a.left > b.left && a.right < b.right && a.top > b.top && a.bottom < b.bottom
    const found: string[] = []
    areas.forEach((a, i) => {
      for (const b of areas.slice(i + 1))
        if (touches(a, b) && !inside(a, b) && !inside(b, a)) found.push('areas overlap')
      for (const card of cards) if (touches(a, card) && !inside(card, a)) found.push('card leaves its area')
    })
    for (const title of titles) if (cards.some((card) => touches(title, card))) found.push('title covers a card')
    for (const path of document.querySelectorAll<SVGPathElement>('.react-flow__edge-path')) {
      const matrix = path.getScreenCTM()!
      const length = path.getTotalLength()
      const points = Array.from({ length: 301 }, (_, i) =>
        path.getPointAtLength((length * i) / 300).matrixTransform(matrix)
      )
      const hits = (box: DOMRect) =>
        points.some(
          ({ x, y }) => x > box.left + 1.5 && x < box.right - 1.5 && y > box.top + 1.5 && y < box.bottom - 1.5
        )
      if (cards.some(hits)) found.push('link crosses a card')
      if (titles.some(hits)) found.push('link crosses a title')
    }
    return found
  })

const engine: Item[] = [
  { id: 'src', type: 'folder' },
  { id: 'main.rs', type: 'file', parent: 'src', group: 'engine/core' },
  { id: 'cache.rs', type: 'file', parent: 'src', group: 'engine/cache' },
  { id: 'store', type: 'folder', parent: 'src', group: 'db' },
  { id: 'rows.rs', type: 'file', parent: 'store' },
  { id: 'index.rs', type: 'file', parent: 'store' },
  { id: 'main()', parent: 'main.rs', tags: ['entry'] },
  { id: 'warm()', parent: 'cache.rs' },
  { id: 'read()', parent: 'rows.rs' },
  { id: 'seek()', parent: 'index.rs' },
  { id: 'page()', parent: 'index.rs' },
]
const calls = [
  call('main()', 'warm()'),
  call('main()', 'read()'),
  call('main()', 'seek()'),
  call('main()', 'page()'),
]

test('named groups inherit through folders, nest by path and can be swapped for folders', async ({ page }) => {
  await open(page, engine, calls)
  await expect(area(page, 'engine')).toBeVisible()
  for (const name of ['core / main.rs', 'cache / cache.rs', 'db / store', 'rows.rs', 'index.rs'])
    await expect(area(page, name)).toBeVisible()
  await expect(area(page, 'src')).toHaveCount(0)
  expect(await problems(page)).toEqual([])
  await page.getByLabel('Group by').selectOption('folder')
  await expect(area(page, 'src')).toBeVisible()
  await expect(area(page, 'engine')).toHaveCount(0)
  expect(await problems(page)).toEqual([])
  await page.getByLabel('Group by').selectOption('off')
  await expect(page.locator('.area')).toHaveCount(0)
})

test('each main group has its own color, shared by its subgroups and kept while folded or moving', async ({
  page,
}) => {
  await open(page, engine, calls)
  const tone = (name: string) => area(page, name).getAttribute('data-tone')
  const color = (name: string) => area(page, name).evaluate((box) => getComputedStyle(box).backgroundColor)
  await expect(area(page, 'engine')).toBeVisible()
  const [main, db] = [await tone('engine'), await tone('db / store')]
  expect(main).not.toBe(db)
  expect(await tone('core / main.rs')).toBe(main)
  expect(await tone('cache / cache.rs')).toBe(main)
  expect(await tone('rows.rs')).toBe(db)
  expect(await color('core / main.rs')).not.toBe(await color('cache / cache.rs'))

  await page.getByLabel('Color by').selectOption('group')
  await expect(page.locator('.route-keys button')).toHaveText(['engine', 'db'])
  await expect(page.locator('.card', { hasText: 'seek()' })).toHaveAttribute('data-tone', db!)
  await fold(page, 'db / store').click()
  await expect(page.locator('.tinted')).toHaveAttribute('data-tone', db!)
  await unfold(page, 'db / store').click()

  await page.keyboard.press('Control+k')
  await page.locator('dialog input').fill('seek()')
  await page.locator('.matches button').first().click()
  await expect(page.locator('.card.active')).toContainText('seek()')
  expect(await area(page, 'engine / core / main.rs').getAttribute('data-tone')).toBe(main)
})

test('folding a group merges its links and opens level by level', async ({ page }) => {
  await open(page, engine, calls)
  await fold(page, 'db / store').click()
  await expect(page.locator('.card.folded')).toHaveText(/3 symbols/)
  await expect(unfold(page, 'db / store')).toBeFocused()
  const merged = page.locator('.react-flow__edge[aria-label="main() → db / store · calls · Recorded"]')
  await expect(merged).toHaveCount(1)
  await expect(merged).toContainText('×3')
  await expect(page.locator('.react-flow__edge')).toHaveCount(2)
  await page.keyboard.press('Enter')
  await expect(page.locator('.card.folded')).toHaveCount(0)
  await expect(fold(page, 'db / store')).toBeFocused()

  await page.getByTitle('Fold all groups').click()
  await expect(page.locator('.card')).toHaveCount(2)
  await expect(page.locator('.react-flow__edge')).toHaveCount(1)
  await unfold(page, 'db / store').click()
  await expect(unfold(page, 'rows.rs')).toBeVisible()
  await expect(unfold(page, 'index.rs')).toBeVisible()
  expect(await problems(page)).toEqual([])
  await page.getByTitle('Open all groups').click()
  await expect(page.locator('.card')).toHaveCount(5)
})

test('searching for a symbol opens the groups around it and keeps the others folded', async ({ page }) => {
  await open(page, engine, calls)
  await expect(area(page, 'engine')).toBeVisible()
  await page.getByTitle('Fold all groups').click()
  await expect(page.locator('.card.folded')).toHaveCount(2)
  await page.keyboard.press('Control+k')
  await page.locator('dialog input').fill('seek()')
  await page.locator('.matches button').first().click()
  await expect(page.locator('.card.active')).toContainText('seek()')
  await expect(page.locator('.card.active')).not.toHaveClass(/folded/)
  await expect(page.locator('.card.folded')).toContainText('engine')
})

test('forty nested levels each keep their own area, with links outside every card', async ({ page }) => {
  const depth = 39
  const items: Item[] = [{ id: 'hub()', tags: ['entry'] }]
  for (let i = 0; i < depth; i++) {
    items.push({ id: 'level ' + i, type: 'folder', parent: i ? 'level ' + (i - 1) : undefined })
    items.push({ id: 'step' + i + '()', parent: 'level ' + i })
  }
  await open(
    page,
    items,
    Array.from({ length: depth }, (_, i) => call('hub()', 'step' + i + '()'))
  )
  await expect(page.locator('.area')).toHaveCount(depth)
  await expect(page.locator('.card')).toHaveCount(depth + 1)
  const nested = await page.evaluate((count) => {
    const box = (i: number) => document.querySelector('[data-level="level ' + i + '"]')!.getBoundingClientRect()
    return Array.from({ length: count - 1 }, (_, i) => {
      const [outer, inner] = [box(i), box(i + 1)]
      return (
        inner.left > outer.left &&
        inner.right < outer.right &&
        inner.top > outer.top &&
        inner.bottom < outer.bottom
      )
    })
  }, depth)
  expect(nested.every(Boolean)).toBe(true)
  await fold(page, 'level 20').evaluate((button: HTMLElement) => button.click())
  await expect(page.locator('.area')).toHaveCount(20)
  await expect(page.locator('.card.folded')).toContainText('19 symbols')
})

test('levels that hold a single level share one title and broken group paths are refused', async ({ page }) => {
  const chain: Item[] = Array.from({ length: 300 }, (_, i) => ({
    id: 'd' + i,
    type: 'folder',
    parent: i ? 'd' + (i - 1) : undefined,
  }))
  await open(
    page,
    [...chain, { id: 'deep()', parent: 'd299', tags: ['entry'] }, { id: 'api()' }],
    [call('deep()', 'api()')]
  )
  await expect(page.locator('.area')).toHaveCount(1)
  await expect(page.locator('.area strong')).toHaveText('d0 / … / d298 / d299')
  await expect(page.getByLabel('Group by').locator('option')).toHaveText(['Folders', 'No groups'])
  await page.locator('input[type=file]').setInputFiles({
    name: 'bad.json',
    mimeType: 'application/json',
    buffer: Buffer.from(
      JSON.stringify({ version: 1, project: 'x', nodes: [symbol({ id: 'a', group: 'engine//db' })], edges: [] })
    ),
  })
  await expect(page.getByRole('alert')).toContainText('group')
})

test('side panels stay slim and leave most of the window to the map', async ({ page }) => {
  await open(page, engine, calls)
  await expect(area(page, 'engine')).toBeVisible()
  for (const [width, height] of [
    [1920, 1080],
    [1440, 900],
    [1280, 720],
  ]) {
    await page.setViewportSize({ width, height })
    const box = async (selector: string) => (await page.locator(selector).boundingBox())!
    const [tree, details, map] = [await box('.tree'), await box('.inspector'), await box('.react-flow')]
    expect(tree.width).toBeLessThanOrEqual(212)
    expect(details.width).toBeLessThanOrEqual(272)
    expect(map.width / width).toBeGreaterThan(0.66)
    expect(map.height / height).toBeGreaterThan(0.64)
    for (const selector of ['.tree', '.inspector'])
      expect(await page.locator(selector).evaluate((panel) => panel.scrollWidth - panel.clientWidth)).toBe(0)
  }
})
