import { test, expect, type Page } from '@playwright/test'

const node = (id: string, tags: string[] = []) => ({
  id,
  label: id + '()',
  type: 'function',
  file: id + '.rs',
  tags,
})
const link = (from: string, to: string, type = 'calls') => ({ from, to, type, evidence: 'inferred' })
type Links = ReturnType<typeof link>[]

async function open(page: Page, names: string[], edges: Links) {
  await page.goto('/')
  await page.locator('input[type=file]').setInputFiles({
    name: 'links.json',
    mimeType: 'application/json',
    buffer: Buffer.from(
      JSON.stringify({
        version: 1,
        project: 'links',
        nodes: names.map((name, i) => node(name, i ? [] : ['entry'])),
        edges,
      })
    ),
  })
  await expect(page.locator('.card').first()).toBeVisible()
  await page.locator('select').filter({ hasText: '1 step' }).selectOption('2')
}

// Reports every link that leaves its own two cards, crosses a card, or hides another label.
const problems = (page: Page) =>
  page.evaluate(() => {
    const cards = Array.from(document.querySelectorAll('.card'), (element) => ({
      name: element.querySelector('strong')!.textContent!,
      box: element.getBoundingClientRect(),
    }))
    const found: string[] = []
    for (const edge of document.querySelectorAll('.react-flow__edge')) {
      const title = edge.getAttribute('aria-label')!
      const [source, target] = title.split(' · ')[0].split(' → ')
      const path = edge.querySelector<SVGPathElement>('.react-flow__edge-path')!
      const matrix = path.getScreenCTM()!
      const length = path.getTotalLength()
      const at = (t: number) => path.getPointAtLength(length * t).matrixTransform(matrix)
      const attached = (name: string, { x, y }: DOMPoint) => {
        const { box } = cards.find((card) => card.name === name)!
        const side = Math.min(Math.abs(x - box.left), Math.abs(x - box.right))
        return side < 2 && y > box.top && y < box.bottom
      }
      if (!attached(source, at(0))) found.push(title + ' starts away from its source')
      if (!attached(target, at(1))) found.push(title + ' ends away from its target')
      for (const { name, box } of cards) {
        const inside = Array.from({ length: 201 }, (_, i) => at(i / 200)).some(
          ({ x, y }) => x > box.left + 2 && x < box.right - 2 && y > box.top + 2 && y < box.bottom - 2
        )
        if (inside) found.push(title + ' crosses ' + name)
      }
    }
    const labels = Array.from(document.querySelectorAll('.react-flow__edge-textwrapper'), (element) =>
      element.getBoundingClientRect()
    )
    const touches = (a: DOMRect, b: DOMRect) =>
      a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5
    labels.forEach((label, i) => {
      if (labels.slice(i + 1).some((other) => touches(label, other))) found.push('labels overlap')
      if (cards.some(({ box }) => touches(label, box))) found.push('label covers a card')
    })
    return found
  })

test('links that skip a step or return keep clear of the cards between them', async ({ page }) => {
  await open(
    page,
    ['hub', 'caller', 'callee'],
    [link('caller', 'hub'), link('hub', 'callee'), link('caller', 'callee'), link('callee', 'caller')]
  )
  await expect(page.locator('.react-flow__edge')).toHaveCount(4)
  expect(await problems(page)).toEqual([])
})

test('a direct link and a two-step route to the same card stay apart', async ({ page }) => {
  await open(
    page,
    ['hub', 'caller', 'above', 'middle', 'below', 'last'],
    [
      ...['above', 'middle', 'below'].map((name) => link('hub', name)),
      link('caller', 'hub'),
      link('caller', 'middle'),
      link('middle', 'last'),
      link('last', 'hub'),
    ]
  )
  await expect(page.locator('.react-flow__edge')).toHaveCount(7)
  expect(await problems(page)).toEqual([])
})

test('dense fan-out keeps separate link ends, readable labels and compact cards', async ({ page }) => {
  const names = Array.from({ length: 14 }, (_, i) => 'step' + i)
  await open(
    page,
    ['hub', 'caller', ...names],
    [
      link('caller', 'hub'),
      ...names.map((name) => link('hub', name)),
      link('hub', 'step3'),
      link('caller', 'step9'),
    ]
  )
  await expect(page.locator('.card.compact')).toHaveCount(16)
  await expect(page.locator('.react-flow__edge')).toHaveCount(16)
  expect(await problems(page)).toEqual([])
  const starts = await page
    .locator('.react-flow__edge-path')
    .evaluateAll((paths) => paths.map((path) => path.getAttribute('d')!.split('C')[0]))
  expect(new Set(starts).size).toBe(starts.length)
})

test('cycles, recursion and parallel relationships keep their own route and color', async ({ page }) => {
  const names = ['hub', 'up', 'up2', 'a', 'b', 'c', 'd', 'e']
  const pairs = 'up-hub up2-hub up2-a hub-a hub-b hub-c a-d b-d d-e hub-e e-hub b-b a-b up-e'.split(' ')
  await open(page, names, [
    ...pairs.map((pair) => link(...(pair.split('-') as [string, string]))),
    link('hub', 'c', 'uses'),
  ])
  await page.getByText('Filters', { exact: true }).click()
  await page.getByRole('checkbox', { name: 'uses' }).check()
  await page.getByText('Apply filters').click()
  await expect(page.locator('.react-flow__edge')).toHaveCount(15)
  expect(await problems(page)).toEqual([])
  const stroke = (name: string) =>
    page
      .locator('.react-flow__edge[aria-label^="' + name + '"] .react-flow__edge-path')
      .evaluate((path) => (path as SVGPathElement).style.stroke)
  expect(await stroke('e() → hub()')).toContain('rose')
  expect(await stroke('b() → b()')).toContain('rose')
  expect(await stroke('up2() → a()')).toContain('blue')
})
