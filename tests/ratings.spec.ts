import { test, expect, type Page } from '@playwright/test'
import { sealOf } from '../desktop/bridge/project/seal.mjs'
import { cart, commits, part, references } from './rating-plan'

const symbol = { id: 'shop/cart.ts', label: 'cart.ts', type: 'file' }
const map = { version: 1, project: 'store', nodes: [symbol], edges: [] }
const search = part('rating2', 'Search', (about) => (about === 'innovation' ? undefined : 'yes'))
const stock = { ...cart, id: 'rating3', title: 'Stock', considered: [] }
const done = (claimed_at: string) => ({
  id: 'task1',
  agent: 'claude',
  title: 'Retry',
  status: 'done',
  nodes: ['shop/cart.ts'],
  claimed_at,
  done_at: '2026-06-03T10:00:00Z',
})
const plan = { version: 1, project: 'Store', references, commits, ratings: [search, cart, stock] }

// Rates get old, so the tests have a day of their own.
test.beforeEach(({ page }) => page.clock.setFixedTime('2026-06-10T10:00:00Z'))

// The tools seal what they write. Without that seal it counts as written by hand.
const seal = (part: string, list: { id: string; seal?: string }[] = []) =>
  list.map((entry) => ({ ...entry, seal: entry.seal ?? sealOf(part, entry) }))
type Plan = Record<'references' | 'commits' | 'ratings', { id: string }[]>
async function start(page: Page, given: object) {
  const { references, commits, ratings } = given as Plan
  const project = {
    ...given,
    references: seal('references', references),
    commits: seal('commits', commits),
    ratings: seal('ratings', ratings),
  }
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
  // What everybody builds it with, and the rates. Innovation stands beside their average.
  const rows = card(page, 'Cart').locator('.scores tbody tr')
  await expect(rows.locator('th')).toHaveText(['This projectTypeScript', '1alphaRust', '2betaGo', '3gammaPHP'])
  await expect(card(page, 'Cart').locator('.scores thead th')).toHaveText([
    'Repository and technology',
    'Ready',
    'Mature',
    'Advanced',
    'Rate',
    'Innovation',
  ])
  for (const [place, rates] of [
    ['6.1', '8.0', '3.6', '5.9', '4.0'],
    ['10.0', '9.5', '6.8', '8.8', '5.5'],
    ['10.0', '7.0', '8.7', '8.6', '4.0'],
    ['7.8', '7.0', '1.0', '5.3', '1.0'],
  ].entries())
    await expect(rows.nth(place).locator('td')).toHaveText(rates)
  await expect(card(page, 'Search').locator('.head strong')).toHaveText('10.0')
  // What the last rated commit did to a part stands beside its rate.
  await expect(card(page, 'Cart').locator('.head .trend')).toHaveText('Improvement +1.7')
  await expect(page.locator('.hero strong')).toHaveText('8.0')
  await expect(page.locator('.hero dd')).toHaveText(['8.1', '9.0', '6.8', '4.0'])
  await expect(page.locator('.hero')).toContainText('Average of 2 active parts')
  await expect(card(page, 'Stock').locator('.head strong')).toHaveText('–')
  await expect(card(page, 'Stock').locator('.head .chip:not(.trend)')).toHaveText('Does not count')
  await expect(card(page, 'Stock')).toContainText('Name in considered at least 2 other repositories')
  await expect(card(page, 'Cart').locator('ol li')).toHaveText([
    'Predicts the stockAdvanced · 2 of 3 do it',
    'Repeats failed callsReady · 2 of 3 do it',
    'Runs for yearsMature · 1 of 3 do it',
  ])
  await expect(card(page, 'Cart').locator('.body')).toContainText('and 2 more')
  await expect(card(page, 'Cart').locator('.body')).toContainText('Ahead of all three in 2 criteria')
  const width = (row: number) =>
    rows
      .nth(row)
      .locator('.level i span')
      .first()
      .evaluate((bar) => bar.getBoundingClientRect().width)
  expect((await width(0)) / (await width(1))).toBeCloseTo(0.61, 1)
})

test('only what somebody else checked for the code of today is part of the average', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  const [old, unseen, wrong] = ['Old', 'Unseen', 'Wrong'].map((title) => ({ ...cart, id: title, title }))
  const answers = structuredClone(cart.review.answers)
  Object.assign(answers[1].own, { does: 'no', note: 'It oversells' })
  Object.assign(answers[3].best[1], { does: 'partly' })
  const planned = {
    ...cart,
    id: 'Planned',
    title: 'Planned',
    checks: cart.checks.map((c) => ({ ...c, best: [] })),
  }
  const ratings = [
    search,
    { ...old, moved_to: 'c'.repeat(40) },
    { ...unseen, review: undefined },
    { ...wrong, review: { ...cart.review, answers } },
    planned,
  ]
  await start(page, { ...plan, ratings })
  await expect(page.locator('h2.standing')).toHaveText([
    /^Active 1/,
    /^Waiting for a review 2/,
    /^Out of date 1/,
    /^Not finished 1/,
  ])
  await expect(page.locator('.rating .head b')).toHaveText(['Search', 'Wrong', 'Unseen', 'Old', 'Planned'])
  await expect(page.locator('.rating .head .chip:not(.trend)')).toHaveText([
    'Disputed',
    'Not reviewed',
    'Out of date',
    'Planned',
  ])
  await expect(page.locator('.hero strong')).toHaveText('10.0')
  await expect(page.locator('.hero')).toContainText('Average of 1 active part')
  // The old rate stays readable, with the reason why it does not count.
  await expect(card(page, 'Old').locator('.head strong')).toHaveText('5.9')
  await expect(card(page, 'Old').locator('ol li')).toHaveText(['Its code changed by commit ccccccc.'])
  await expect(card(page, 'Planned').locator('ol li').first()).toHaveText('Counts in cents')
  await expect(card(page, 'Wrong').locator('ol li')).toHaveText([
    'Holds the stockFor this project: partly, and the review says no. It oversells',
    'Opens old ordersFor beta: yes, and the review says partly',
  ])
  await card(page, 'Wrong')
    .getByRole('button', { name: /^Show the comparison/ })
    .click()
  const row = (name: RegExp) => card(page, 'Wrong').getByRole('row', { name })
  await expect(
    row(/Holds the stock/)
      .getByRole('cell')
      .first()
  ).toContainText('Review: No')
  await expect(row(/Opens old orders/).getByRole('cell')).toContainText(['Yes', 'Yes', 'Review: Partly', 'Yes'])
  await expect(page.locator('.hero')).toContainText('2 parts wait for a review')
  await page.locator('.hero').getByRole('button', { name: 'Copy the request' }).click()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('with the tool rate_review')
  // Without an active part there is no average.
  await start(page, { ...plan, ratings: ratings.slice(1) })
  await expect(page.locator('.hero strong')).toHaveText('–')
  await expect(page.locator('.hero')).toContainText('No part counts yet')
  await page.clock.setFixedTime('2026-12-30T10:00:00Z')
  await start(page, plan)
  await expect(card(page, 'Search').locator('.head .chip:not(.trend)')).toHaveText('Out of date')
  await expect(card(page, 'Search')).toContainText('The comparison is older than 180 days.')
})

test('the comparison names the place that shows each answer', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await start(page, plan)
  const cart = card(page, 'Cart')
  await cart.getByRole('button', { name: 'Show the comparison · 12 criteria' }).click()
  await expect(cart.locator('.aspect')).toHaveText([/^Ready/, /^Mature/, /^Advanced/, /^Innovation/])
  await expect(cart.getByRole('row', { name: /^Built with/ }).getByRole('cell')).toHaveText([
    'TypeScript',
    'Rust',
    'Go',
    'PHP',
  ])
  const row = cart.getByRole('row', { name: /^Counts in cents/ })
  await expect(row.getByRole('rowheader')).toContainText('People pay with it.')
  await expect(row.getByRole('cell')).toContainText(['In the cart', 'Yes', 'Yes', 'Yes'])
  await row.getByRole('button', { name: 'beta: Yes. Copy the link' }).click()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    'https://git.example/beta/shop/blob/v1/cart.ts'
  )
  // A no names the place where somebody looked.
  const none = cart
    .getByRole('row', { name: /^Works without/ })
    .getByRole('button', { name: 'alpha: No. Copy the link' })
  await expect(none).toBeVisible()
  await row.getByRole('button', { name: 'cart.ts' }).click()
  await expect(page.getByRole('button', { name: 'Nodes', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Back', exact: true }).click()
  await card(page, 'Cart').getByRole('button', { name: /^Cart/ }).click()
  const details = page.locator('.inspector')
  await expect(details).toContainText('Ahead of all three')
  await expect(details).toContainText('Ideas that the others haveReads a list on paper')
  await details.getByRole('button', { name: /alpha/ }).click()
  await expect(details.getByRole('heading', { name: 'alpha' })).toBeVisible()
  await expect(page.locator('.toolbar h1')).toHaveText('Ratings')
})

test('everybody can read how it was chosen, what changed, and every earlier rate', async ({ page }) => {
  await start(page, plan)
  const foot = card(page, 'Cart').locator('.foot')
  await expect(foot.locator('.commit')).toHaveText('bbbbbbb')
  await expect(foot).toContainText('Compared by codex')
  await expect(foot).toContainText('reviewed bygemini')
  await foot.getByRole('button', { name: /^Show the comparison/ }).click()
  const record = card(page, 'Cart').locator('.record')
  const history = card(page, 'Cart').locator('.history')
  await expect(record).toContainText('Searched for carts with many stars.')
  await expect(record).toContainText('beta sells in the same way.')
  await expect(record.getByRole('listitem').filter({ hasText: 'epsilon' })).toContainText('Nobody looks after it.')
  await expect(record).toContainText('The law changed.Criterion added: Opens old orders. codex, May 1, 2026')
  // A commit that nobody rated stays empty, and the next one is compared with the last real result.
  const rows = history.locator('tbody tr')
  await expect(rows).toHaveText([
    'bbbbbbbMay 31, 2026Keep orders6.18.03.65.94.0Improvement +1.7gemini',
    'dddddddMay 15, 2026Round up———————',
    'aaaaaaaApr 30, 2026Count in cents4.05.03.64.21.0Not comparable1 correctiongemini',
    '0000000Apr 28, 2026Begin4.05.03.63.11.0First rategemini',
  ])
  // The panel is narrow and keeps to the rate.
  await card(page, 'Cart').getByRole('button', { name: /^Cart/ }).click()
  const panel = page.locator('.inspector')
  await expect(panel.locator('.history tbody tr')).toHaveCount(4)
  await expect(panel.locator('.history tbody tr').first()).toContainText('Improvement +1.7', {
    useInnerText: true,
  })
  await expect(panel.locator('.history .aspects').first()).toBeHidden()
  expect(await panel.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true)
})

test('the whole project shows commit by commit where its parts are going', async ({ page }) => {
  const worse = cart.history.map((round, place) =>
    place === 3 ? { ...round, rate: 3.9, own: cart.checks.map(({ own }) => own) } : round
  )
  await start(page, { ...plan, ratings: [cart, { ...search, history: worse }] })
  await page.getByRole('button', { name: 'Commits', exact: true }).click()
  const rows = page.locator('.commits tbody tr')
  await expect(rows.locator('code')).toHaveText(['eeeeeee', 'bbbbbbb', 'ddddddd', 'aaaaaaa', '0000000'])
  await expect(rows.first()).toContainText('None that has a rating')
  await expect(rows.nth(1).getByRole('cell').nth(3)).toHaveText('4.9')
  await expect(rows.nth(1).locator('.part')).toHaveText(['Cart5.9Improvement +1.7', 'Search3.9Regression −0.3'])
  await expect(rows.nth(1)).toContainText('Average of 2 parts')
  await expect(rows.nth(2).locator('.rate, .aspects')).toHaveText(['—', '—', '—', '—', '—'])
  await expect(rows.nth(2).locator('.part')).toHaveText('Cart')
  await page.getByLabel('Filter ratings').fill('round up')
  await expect(rows).toHaveCount(1)
  await rows.getByRole('button', { name: /^Cart/ }).click()
  await expect(page.locator('.inspector h2.title')).toHaveText('Cart')
  await expect(page.locator('.toolbar h1')).toHaveText('Ratings')
  await expect(page.locator('.inspector .latest')).toHaveCount(0)
  await start(page, { ...plan, commits: undefined, ratings: [{ ...cart, history: undefined }] })
  await page.getByRole('button', { name: 'Commits', exact: true }).click()
  await expect(page.locator('.page')).toContainText('as soon as an agent starts its work')
})

test('a rate gets old when its part changes, and a change by hand does not count', async ({ page }) => {
  const label = page.locator('.rating .head .chip:not(.trend)')
  await start(page, { ...plan, ratings: [search, cart], tasks: [done('2026-05-31T10:00:00Z')] })
  await expect(page.locator('.rating')).toHaveCount(2)
  await expect(label).toHaveCount(0)
  await start(page, { ...plan, tasks: [done('2026-06-02T10:00:00Z')] })
  await expect(card(page, 'Cart').locator('.head .chip:not(.trend)')).toHaveText('Out of date')
  await expect(card(page, 'Cart')).toContainText('task1 "Retry" changed it since.')
  const sealed = { ...cart, seal: sealOf('ratings', cart) }
  await start(page, { ...plan, ratings: [sealed] })
  await expect(page.locator('.rating .head strong')).toHaveText('5.9')
  await start(page, { ...plan, ratings: [{ ...sealed, checks: search.checks }] })
  await expect(page.locator('.rating .head strong')).toHaveText('–')
  await expect(page.locator('.rating')).toContainText('Somebody changed it by hand.')
  // A rating from before criteria were fixed stays readable and says what it lacks.
  const { id, title, technology, references: three, uses } = cart
  const checks = cart.checks.slice(0, 9).map(({ why, ...check }) => check)
  await start(page, { ...plan, ratings: [{ id, title, technology, references: three, uses, checks }] })
  await expect(label).toHaveText('Does not count')
  await page.getByRole('button', { name: /^Show the comparison/ }).click()
  await expect(page.locator('.comparison')).toContainText('Predicts the stock')
})

test('without ratings the tab says how to get them', async ({ page }) => {
  await start(page, { version: 1, project: 'Store' })
  await expect(page.getByRole('heading', { name: 'See how good each part is' })).toBeVisible()
  await expect(page.locator('.snippet pre')).toContainText('Fix what will be compared before you look for answers')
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
  const late = { ...cart, id: 'late', title: 'Late', moved_to: 'c'.repeat(40) }
  const ratings = [cart, search, late, ...many]
  await start(page, { ...plan, references: [...references, ...others], ratings })
  await expect(page.locator('.rating')).toHaveCount(30)
  // The heading counts all of them, also those that are not shown yet.
  await expect(page.locator('h2.standing')).toHaveText([/^Active 62/])
  await page.getByRole('button', { name: 'Show more of 63 parts' }).click()
  await expect(page.locator('.rating')).toHaveCount(60)
  await expect(page.locator('.latest button').first()).toBeVisible()
  await expect(page.locator('.latest')).not.toContainText('alpha')
  await page.getByRole('button', { name: 'Repositories 183' }).click()
  const rows = page.locator('.repositories tbody tr')
  await expect(rows).toHaveCount(100)
  // What serves most parts comes first, with its average rate from those that count.
  await expect(rows.first()).toContainText('alpha sells in the same way.')
  await expect(rows.first().getByRole('cell')).toHaveText(['CartLateSearch', '13K', '8.8'])
  await page.getByLabel('Filter ratings').fill('beta41')
  await expect(rows).toHaveCount(1)
  await rows.getByRole('button', { name: 'beta41', exact: true }).click()
  await expect(page.locator('.inspector')).toContainText('https://git.example/beta/shop41')
  await rows.getByRole('button', { name: 'Part 41' }).click()
  await expect(page.locator('.rating')).toHaveCount(1)
  await expect(page.locator('.rating .scores')).toContainText('beta41')
})
