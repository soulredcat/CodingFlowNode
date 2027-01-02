import { test, expect, type Page } from '@playwright/test'
import { sealOf } from '../desktop/bridge/project/seal.mjs'

type Does = 'yes' | 'partly' | 'no'
const symbol = { id: 'shop/cart.ts', label: 'cart.ts', type: 'file' }
const map = { version: 1, project: 'store', nodes: [symbol], edges: [] }
const references = ['alpha', 'beta', 'gamma'].map((title) => ({
  id: title,
  title,
  link: `https://git.example/${title}/shop`,
  version: 'v1',
  stars: 12500,
  text: 'Sells in the same way.',
}))
const file = (place: number, name = 'cart.ts') => references[place].link + '/blob/v1/' + name
const check = (about: string, text: string, own: Does, does: Does[], more = {}) => ({
  text,
  about,
  own,
  note: 'In the cart',
  ...more,
  best: does.map((answer, place) => ({ reference: references[place].id, does: answer, link: file(place) })),
})
const cart = {
  id: 'rating1',
  title: 'Cart',
  technology: 'TypeScript',
  by: 'codex',
  nodes: ['shop/cart.ts'],
  updated_at: '2026-06-01T10:00:00Z',
  references: ['alpha', 'beta', 'gamma'],
  uses: ['Rust', 'Go', 'PHP'].map((technology, place) => ({
    reference: references[place].id,
    technology,
    link: file(place, 'README.md'),
  })),
  checks: [
    check('ready', 'Counts in cents', 'yes', ['yes', 'yes', 'yes'], { at: 'shop/cart.ts' }),
    check('ready', 'Holds the stock', 'partly', ['yes', 'yes', 'yes']),
    check('ready', 'Repeats failed calls', 'no', ['yes', 'yes', 'no']),
    check('mature', 'Opens old orders', 'yes', ['yes', 'yes', 'yes']),
    check('mature', 'Runs for years', 'no', ['yes', 'no', 'no']),
    check('mature', 'Knows every currency', 'yes', ['partly', 'no', 'no']),
    check('advanced', 'Works without a network', 'yes', ['no', 'no', 'no']),
    check('advanced', 'Speaks many languages', 'no', ['partly', 'yes', 'no']),
    check('advanced', 'Predicts the stock', 'no', ['yes', 'yes', 'no']),
  ],
}
const search = { ...cart, id: 'rating2', title: 'Search', checks: cart.checks.map((c) => ({ ...c, own: 'yes' })) }
const stock = { ...cart, id: 'rating3', title: 'Stock', checks: cart.checks.slice(1) }
const done = (claimed_at: string) => ({
  id: 'task1',
  agent: 'codex',
  title: 'Retry',
  status: 'done',
  nodes: ['shop/cart.ts'],
  claimed_at,
  done_at: '2026-06-03T10:00:00Z',
})
const plan = { version: 1, project: 'Store', references, ratings: [search, cart, stock] }

async function start(page: Page, project: object) {
  await page.goto('/')
  const file = (name: string, data: object) => ({
    name,
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(data)),
  })
  const files = [file('store.json', map), file('store.project.json', project)]
  await page.locator('input[type=file]').setInputFiles(files)
  await page.getByRole('button', { name: 'Ratings', exact: true }).click()
}
const card = (page: Page, name: string) => page.locator('.rating', { has: page.locator('b', { hasText: name }) })

test('each part stands next to the three best, the weakest first', async ({ page }) => {
  await start(page, plan)
  await expect(page.getByRole('button', { name: 'Ratings', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.rating .head b')).toHaveText(['Cart', 'Search', 'Stock'])
  // What everybody builds it with, and the rates for ready, mature and advanced with their average.
  const rows = card(page, 'Cart').locator('.scores tbody tr')
  await expect(rows.locator('th')).toHaveText(['This projectTypeScript', '1alphaRust', '2betaGo', '3gammaPHP'])
  for (const [place, rates] of [
    ['6.1', '8.0', '1.0', '5.0'],
    ['10.0', '9.5', '8.1', '9.2'],
    ['10.0', '7.0', '10.0', '9.0'],
    ['7.8', '7.0', '1.0', '5.3'],
  ].entries())
    await expect(rows.nth(place).locator('td')).toHaveText(rates)
  await expect(card(page, 'Search').locator('.head strong')).toHaveText('10.0')
  await expect(card(page, 'Search')).toContainText('Nothing that the best do is missing')
  // The average leaves out what has no rate.
  await expect(page.locator('.hero strong')).toHaveText('7.5')
  await expect(page.locator('.hero dd')).toHaveText(['8.1', '9.0', '5.5'])
  await expect(page.locator('.hero')).toContainText('Average of 2 parts')
  await expect(card(page, 'Stock').locator('.head strong')).toHaveText('–')
  await expect(card(page, 'Stock')).toContainText('It needs at least 3 checks about ready, but has 2.')
  await expect(card(page, 'Cart').locator('ol li')).toHaveText([
    'Predicts the stockAdvanced · 2 of 3 do it',
    'Speaks many languagesAdvanced · 2 of 3 do it',
    'Repeats failed callsReady · 2 of 3 do it',
  ])
  const width = (row: number) =>
    rows
      .nth(row)
      .locator('.level i span')
      .first()
      .evaluate((bar) => bar.getBoundingClientRect().width)
  expect((await width(0)) / (await width(1))).toBeCloseTo(0.61, 1)
})

test('the comparison names the place that shows each answer', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await start(page, plan)
  const cart = card(page, 'Cart')
  await cart.getByRole('button', { name: 'Show the comparison · 9 checks' }).click()
  await expect(cart.locator('.aspect')).toHaveText([/^Ready/, /^Mature/, /^Advanced/])
  await expect(cart.getByRole('row', { name: /^Built with/ }).getByRole('cell')).toHaveText([
    'TypeScript',
    'Rust',
    'Go',
    'PHP',
  ])
  const row = cart.getByRole('row', { name: /Counts in cents/ })
  await expect(row.getByRole('cell')).toHaveText(['Yes', 'Yes', 'Yes', 'Yes'])
  await row.getByRole('button', { name: 'beta: Yes. Copy the link' }).click()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    'https://git.example/beta/shop/blob/v1/cart.ts'
  )
  // A no names the place where somebody looked.
  const none = cart
    .getByRole('row', { name: /Works without/ })
    .getByRole('button', { name: 'beta: No. Copy the link' })
  await expect(none).toBeVisible()
  await row.getByRole('button', { name: 'cart.ts' }).click()
  await expect(page.getByRole('button', { name: 'Nodes', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Back', exact: true }).click()
  await card(page, 'Cart').getByRole('button', { name: /^Cart/ }).click()
  const details = page.locator('.inspector')
  await expect(details).toContainText('Ahead of all three')
  await expect(details).toContainText('Works without a network')
  await details.getByRole('button', { name: /alpha/ }).click()
  await expect(details.getByRole('heading', { name: 'alpha' })).toBeVisible()
  await expect(page.locator('.toolbar h1')).toHaveText('Ratings')
})

test('a rate gets old when its part changes, and a change by hand does not count', async ({ page }) => {
  const label = page.locator('.rating .chip')
  await start(page, { ...plan, tasks: [done('2026-05-31T10:00:00Z')] })
  await expect(page.locator('.rating')).toHaveCount(3)
  await expect(label).toHaveCount(0)
  await expect(card(page, 'Cart').locator('.foot')).toContainText('Compared by codex')
  await expect(card(page, 'Cart').locator('.foot')).toContainText('who works on this part')
  await start(page, { ...plan, tasks: [done('2026-06-02T10:00:00Z')] })
  await expect(card(page, 'Cart').locator('.chip')).toHaveText('Out of date')
  const sealed = { ...cart, seal: sealOf('ratings', cart) }
  await start(page, { ...plan, ratings: [sealed] })
  await expect(page.locator('.rating .head strong')).toHaveText('5.0')
  await start(page, { ...plan, ratings: [{ ...sealed, checks: search.checks }] })
  await expect(page.locator('.rating .head strong')).toHaveText('–')
  await expect(page.locator('.rating')).toContainText('Somebody changed it by hand.')
})

test('without ratings the tab says how to get them', async ({ page }) => {
  await start(page, { version: 1, project: 'Store' })
  await expect(page.getByRole('heading', { name: 'See how good each part is' })).toBeVisible()
  await expect(page.locator('.snippet pre')).toContainText('three best repositories that do the same job')
  // Five tabs and the name of the file fit next to each other.
  for (const width of [1440, 1280, 1024, 900, 760]) {
    await page.setViewportSize({ width, height: 800 })
    const fits = await page.evaluate(() => {
      const name = document.querySelector('.filename span')!
      return name.scrollWidth <= name.clientWidth && document.body.scrollWidth <= innerWidth
    })
    expect(fits, `${width} px`).toBe(true)
  }
})

test('every part has its own repositories, and a page lists hundreds of them', async ({ page }) => {
  const many = Array.from({ length: 60 }, (_, part) => {
    const text = JSON.stringify(cart).replace(/"(alpha|beta|gamma)"/g, `"$1${part}"`)
    return { ...JSON.parse(text.replaceAll('/shop/', `/shop${part}/`)), id: 'r' + part, title: 'Part ' + part }
  })
  const others = many.flatMap((_, part) =>
    references.map((r) => ({
      ...r,
      id: r.id + part,
      title: r.title + part,
      link: r.link + part,
      stars: 100 + part,
    }))
  )
  await start(page, { ...plan, references: [...references, ...others], ratings: [cart, search, ...many] })
  await expect(page.locator('.rating')).toHaveCount(30)
  await page.getByRole('button', { name: 'Show more of 62 parts' }).click()
  await expect(page.locator('.rating')).toHaveCount(60)
  await expect(page.locator('.latest button').first()).toBeVisible()
  await expect(page.locator('.latest')).not.toContainText('alpha')
  await page.getByRole('button', { name: 'Repositories 183' }).click()
  const rows = page.locator('.repositories tbody tr')
  await expect(rows).toHaveCount(100)
  // What serves most parts comes first, with its average rate.
  await expect(rows.first()).toContainText('alpha')
  await expect(rows.first().getByRole('cell')).toHaveText(['CartSearch', '13K', '9.2'])
  await page.getByLabel('Filter ratings').fill('beta41')
  await expect(rows).toHaveCount(1)
  await rows.getByRole('button', { name: 'beta41', exact: true }).click()
  await expect(page.locator('.inspector')).toContainText('https://git.example/beta/shop41')
  await rows.getByRole('button', { name: 'Part 41' }).click()
  await expect(page.locator('.rating')).toHaveCount(1)
  await expect(page.locator('.rating .scores')).toContainText('beta41')
})
