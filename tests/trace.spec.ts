import { test, expect, type Page } from '@playwright/test'

type Item = { id: string; type: string; label?: string; parent?: string; file?: string; tags?: string[] }
type Link = { from: string; to: string; type: string; evidence: string; label?: string }
const call = (from: string, to: string, more = {}): Link => ({
  from,
  to,
  type: 'calls',
  evidence: 'exact',
  ...more,
})
const name = (i: number) => 'step' + i + '()'

// A chain of calls that enters each file twice. Every other file lies in a folder. Many other calls surround it.
function chain(steps: number, crowd = 0) {
  const files = Math.max(1, Math.ceil(steps / 6))
  const nodes: Item[] = Array.from({ length: files }, (_, i) => ({
    id: 'part' + i + '.rs',
    type: 'file',
    parent: i % 2 ? undefined : 'lib',
  }))
  nodes.push({ id: 'lib', type: 'folder' })
  for (let i = 0; i <= steps; i++)
    nodes.push({
      id: name(i),
      type: 'function',
      parent: 'part' + (Math.floor(i / 3) % files) + '.rs',
      tags: i ? [] : ['entry'],
    })
  for (let i = 0; i < crowd; i++) nodes.push({ id: 'other' + i + '()', type: 'function' })
  const edges = Array.from({ length: steps }, (_, i) => call(name(i), name(i + 1)))
  for (let i = 0; i < crowd; i++) edges.unshift(call(name(0), 'other' + i + '()'))
  return { nodes, edges }
}

async function open(page: Page, { nodes, edges }: { nodes: Item[]; edges: Link[] }) {
  await page.goto('/')
  await page.locator('input[type=file]').setInputFiles({
    name: 'route.json',
    mimeType: 'application/json',
    buffer: Buffer.from(
      JSON.stringify({ version: 1, project: 'route', nodes: nodes.map((n) => ({ label: n.id, ...n })), edges })
    ),
  })
  await expect(page.locator('.card').first()).toBeVisible()
}
async function trace(page: Page, target: string) {
  await page.getByText('Trace path', { exact: true }).click()
  await page.locator('dialog input').fill(target)
  await page.locator('.matches button').filter({ hasText: target }).first().click()
}
const names = (page: Page) => page.locator('.timeline button b').allTextContents()

// Where the cards, titles, links and controls get in each other's way.
const problems = (page: Page) =>
  page.evaluate(() => {
    const boxes = (selector: string) =>
      Array.from(document.querySelectorAll(selector), (element) => element.getBoundingClientRect())
    const [areas, cards, titles, labels] = [
      boxes('.area'),
      boxes('.card'),
      boxes('.area > button'),
      boxes('.react-flow__edge-textwrapper'),
    ]
    const [controls] = boxes('.zoom')
    const canvas = document.querySelector('.graph')!.getBoundingClientRect()
    const touches = (a: DOMRect, b: DOMRect) =>
      a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5
    const inside = (a: DOMRect, b: DOMRect) =>
      a.left > b.left - 0.5 && a.right < b.right + 0.5 && a.top > b.top - 0.5 && a.bottom < b.bottom + 0.5
    const found: string[] = []
    titles.forEach((title, i) => {
      if (titles.slice(i + 1).some((other) => touches(title, other))) found.push('titles overlap')
    })
    cards.forEach((card, i) => {
      if (!inside(card, canvas)) found.push('card outside the view')
      if (touches(card, controls)) found.push('controls cover a card')
      if (cards.slice(i + 1).some((other) => touches(card, other))) found.push('cards overlap')
      if (titles.some((title) => touches(title, card))) found.push('title covers a card')
      if (areas.some((area) => touches(area, card) && !inside(card, area))) found.push('card leaves its area')
      if (labels.some((label) => touches(label, card))) found.push('label covers a card')
    })
    areas.forEach((a, i) => {
      for (const b of areas.slice(i + 1))
        if (touches(a, b) && !inside(a, b) && !inside(b, a)) found.push('areas overlap')
    })
    for (const path of document.querySelectorAll<SVGPathElement>('.react-flow__edge-path')) {
      const matrix = path.getScreenCTM()!
      const length = path.getTotalLength()
      const points = Array.from({ length: 301 }, (_, i) =>
        path.getPointAtLength((length * i) / 300).matrixTransform(matrix)
      )
      for (const box of [...cards, ...titles])
        if (
          points.some(({ x, y }) => x > box.left + 1 && x < box.right - 1 && y > box.top + 1 && y < box.bottom - 1)
        )
          found.push('link crosses a card or title')
    }
    return found
  })

test('a route of any length is found, however many other calls there are', async ({ page }) => {
  await open(page, chain(23, 200))
  await trace(page, name(23))
  await expect(page.locator('.timeline small').first()).toHaveText('23 steps')
  expect(await names(page)).toEqual(Array.from({ length: 24 }, (_, i) => name(i)))
  await expect(page.locator('.card')).toHaveCount(24)
  await expect(page.locator('.react-flow__edge')).toHaveCount(23)
  await expect(page.getByLabel('Distance')).toHaveCount(0)
  await expect(page.getByText('Partial result')).toHaveCount(0)
  await page.getByText('Reverse', { exact: true }).click()
  await expect(page.getByText('No recorded route in this direction')).toBeVisible()
})

for (const steps of [5, 12, 60])
  test('a route of ' + steps + ' steps reads in rows and stays on screen', async ({ page }) => {
    await open(page, chain(steps))
    await trace(page, name(steps))
    await expect(page.locator('.card')).toHaveCount(steps + 1)
    await expect(page.locator('.limit')).toHaveCount(0)
    await page.waitForTimeout(100)
    expect(await problems(page)).toEqual([])
    // Rows run from left to right and follow one another from top to bottom.
    const places = await page.locator('.card').evaluateAll((cards) =>
      cards
        .map((card) => ({
          step: Number(card.textContent!.match(/step(\d+)/)![1]),
          box: card.getBoundingClientRect(),
        }))
        .sort((a, b) => a.step - b.step)
        .map(({ box }) => ({ x: Math.round(box.left), y: Math.round(box.top) }))
    )
    const rows = new Set(places.map(({ y }) => y)).size
    expect(rows).toBeGreaterThan(1)
    places.slice(1).forEach((place, i) => {
      const last = places[i]
      expect(place.y > last.y ? place.x === places[0].x : place.y === last.y && place.x > last.x).toBe(true)
    })
    // The arrow keys follow the route into the next row and back.
    await page
      .locator('.card')
      .filter({ hasText: name(0) })
      .first()
      .focus()
    for (let i = 0; i < steps; i++) await page.keyboard.press('ArrowRight')
    await expect(page.locator('.card:focus')).toContainText(name(steps))
    await page.keyboard.press('ArrowRight')
    await expect(page.locator('.card:focus')).toContainText(name(steps))
    await page.keyboard.press('ArrowLeft')
    await expect(page.locator('.card:focus')).toContainText(name(steps - 1))
  })

test('equal routes, containers and repeated calls give one clear route', async ({ page }) => {
  const nodes: Item[] = [
    { id: 'app.rs', type: 'file' },
    { id: 'start()', type: 'function', parent: 'app.rs', tags: ['entry'] },
    ...['b()', 'a()', 'c()'].map((id) => ({ id, type: 'function' })),
    { id: 'store.rs', type: 'file' },
    { id: 'save()', type: 'function', parent: 'store.rs' },
  ]
  const edges = ['c()', 'b()', 'a()'].flatMap((id) => [call('start()', id), call(id, 'save()')])
  edges.push(call('a()', 'save()', { evidence: 'inferred' }))
  await open(page, { nodes, edges })
  await trace(page, 'store.rs')
  // The first ID wins, and the file stands for the function inside it.
  await expect(page.locator('.timeline button b')).toHaveText(['start()', 'a()', 'store.rs'])
  await expect(page.locator('.react-flow__edge-textwrapper').filter({ hasText: '×2' })).toHaveCount(1)
})

test('folding a group on a route keeps the rest of it readable', async ({ page }) => {
  await open(page, chain(12))
  await trace(page, name(12))
  await expect(page.locator('.card')).toHaveCount(13)
  // The route visits this file twice, so it has two areas with one name.
  const areas = page.getByRole('group', { name: 'part1.rs', exact: true })
  await expect(areas).toHaveCount(2)
  await areas.first().getByRole('button').click()
  await expect(page.locator('.card.folded')).toHaveCount(1)
  await page.waitForTimeout(400)
  expect((await problems(page)).filter((problem) => problem !== 'card outside the view')).toEqual([])
})

test('a long name stays on one line until the map gets small', async ({ page }) => {
  const long = 'a_function_with_a_remarkably_long_name()'
  await open(page, {
    nodes: [
      { id: 'a', label: long, type: 'function', tags: ['entry'] },
      { id: 'b', label: 'outer::module::Type::method()', type: 'function' },
    ],
    edges: [call('a', 'b')],
  })
  await expect(page.locator('.graph')).toHaveAttribute('data-far', 'false')
  const lines = () =>
    page.locator('.card strong').evaluateAll((list) =>
      list.map((name) => {
        const range = document.createRange()
        range.selectNodeContents(name)
        return new Set(Array.from(range.getClientRects(), (box) => Math.round(box.top))).size
      })
    )
  expect(await lines()).toEqual([1, 1])
})
