import { test, expect, type Page } from '@playwright/test'

const item = (id: string, type: string, parent?: string, more = {}) => ({ id, label: id, type, parent, ...more })
const call = (from: string, to: string) => ({ from, to, type: 'calls', evidence: 'exact' })
const project = {
  version: 1,
  project: 'keys',
  nodes: [
    item('app.rs', 'file', undefined, { group: 'engine' }),
    item('store.rs', 'file', undefined, { group: 'db' }),
    item('main()', 'function', 'app.rs', { tags: ['entry'] }),
    item('run()', 'function', 'app.rs'),
    item('save()', 'function', 'store.rs'),
    item('load()', 'function', 'store.rs'),
    item('flush()', 'function', 'store.rs'),
  ],
  edges: [call('main()', 'run()'), call('main()', 'save()'), call('main()', 'load()'), call('save()', 'flush()')],
}
async function open(page: Page) {
  await page.goto('/')
  await page.locator('input[type=file]').setInputFiles({
    name: 'keys.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(project)),
  })
  await expect(card(page, 'main()')).toBeVisible()
}
const card = (page: Page, name: string) => page.locator('.card[role=button][aria-label^="' + name + '"]')

test('one Tab stop reaches every box, and Enter opens it', async ({ page }) => {
  await open(page)
  await expect(page.locator('.graph [data-key][tabindex="0"]')).toHaveCount(1)
  await page.getByLabel('Group by').focus()
  // The legend has other controls, but the map itself only stops once.
  for (let i = 0; i < 20; i++) {
    await page.keyboard.press('Tab')
    if (await card(page, 'main()').evaluate((element) => element === document.activeElement)) break
  }
  await expect(card(page, 'main()')).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(page.getByTitle('Zoom out')).toBeFocused()
  await page.keyboard.press('Shift+Tab')

  // Everything on the map can be reached from the first box.
  const reached = new Set<string>()
  const queue: string[][] = [[]]
  while (queue.length) {
    const route = queue.shift()!
    await card(page, 'main()').focus()
    for (const key of route) await page.keyboard.press(key)
    const key = await page.evaluate(() => document.activeElement!.getAttribute('data-key')!)
    if (reached.has(key)) continue
    reached.add(key)
    for (const next of ['ArrowRight', 'ArrowDown', 'ArrowUp', 'ArrowLeft']) queue.push([...route, next])
  }
  const all = await page.locator('.graph [data-key]').evaluateAll((list) => list.map((e) => e.dataset.key))
  expect([...reached].sort()).toEqual(all.sort())

  await card(page, 'save()').focus()
  await page.keyboard.press('Enter')
  await expect(card(page, 'flush()')).toBeVisible()
  await expect(card(page, 'save()')).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await expect(card(page, 'flush()')).toBeFocused()
  await page.keyboard.press('Alt+ArrowLeft')
  await expect(card(page, 'load()')).toBeVisible()
  await expect(card(page, 'main()')).toBeFocused()
})

test('the map follows the keyboard when it is zoomed in', async ({ page }) => {
  await open(page)
  await card(page, 'main()').focus()
  for (let i = 0; i < 4; i++) await page.keyboard.press('+')
  await expect(page.locator('.zoom span')).not.toHaveText('100%')
  for (const name of ['save()', 'main()', 'load()', 'run()']) {
    await card(page, 'main()').focus()
    await card(page, name).focus()
    await expect
      .poll(() =>
        card(page, name).evaluate((element) => {
          const [box, room] = [element, element.closest('.graph')!].map((e) => e.getBoundingClientRect())
          return box.left >= room.left && box.top >= room.top && box.top + 20 <= room.bottom
        })
      )
      .toBe(true)
  }
  await page.keyboard.press('0')
  await expect.poll(() => page.locator('.zoom span').innerText().then(parseFloat)).toBeLessThan(120)
})

test('choosing the shown symbol again adds nothing to go back through', async ({ page }) => {
  await open(page)
  await card(page, 'save()').click()
  await expect(card(page, 'flush()')).toBeVisible()
  await card(page, 'save()').click()
  await card(page, 'save()').click()
  await page.getByTitle('Back').click()
  await expect(card(page, 'load()')).toBeVisible()
})

test('the full map works with the keyboard alone', async ({ page }) => {
  await open(page)
  await page.getByRole('button', { name: 'Full map' }).focus()
  await page.keyboard.press('Enter')
  const map = page.locator('.full .react-flow')
  const spoken = page.locator('.spoken')
  await expect(map).toBeVisible()
  await expect(page.locator('.full [tabindex="0"]')).toHaveCount(1)
  for (let i = 0; i < 20; i++) {
    await page.keyboard.press('Tab')
    if (await map.evaluate((element) => element === document.activeElement)) break
  }
  await expect(map).toBeFocused()
  await expect(spoken).toContainText('·')

  const names = new Set<string>()
  const read = async () => (await spoken.innerText()).split(' · ')[0]
  for (const key of ['ArrowLeft', 'ArrowUp', 'ArrowDown', 'ArrowRight', 'ArrowUp', 'ArrowLeft'])
    for (let i = 0; i < 6; i++) {
      names.add(await read())
      await page.keyboard.press(key)
    }
  expect([...names].sort()).toEqual(['flush()', 'load()', 'main()', 'run()', 'save()'])

  // Search the way to one symbol, because the arrangement decides where it is.
  const ways = ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp']
  for (let i = 0; (await read()) !== 'save()' && i < 40; i++)
    await page.keyboard.press(ways[((i * 7) % 4) ^ ((i >> 3) % 2)])
  expect(await read()).toBe('save()')
  // The frame lies around the symbol, also after the map moved below it.
  const frame = page.locator('.full-cursor')
  const before = (await frame.boundingBox())!
  await page.keyboard.press('+')
  await expect.poll(async () => (await frame.boundingBox())!.width).toBeGreaterThan(before.width * 1.3)
  await page.keyboard.press('Enter')
  await expect(page.locator('.full')).toHaveAttribute('data-active', 'save()')
  await expect(page.locator('.inspector')).toContainText('save()')
  await page.keyboard.press('Enter')
  await expect(card(page, 'flush()')).toBeVisible()
  await expect(card(page, 'save()')).toBeFocused()
})

test('from afar the arrow keys move between files and enter them', async ({ page }) => {
  const functions = (file: string) =>
    Array.from({ length: 60 }, (_, i) => item(file + i, 'function', file + '.rs', i ? {} : { tags: ['entry'] }))
  const files = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k', 'l', 'm', 'n', 'o', 'p']
  const nodes = files.flatMap((name) => [item(name + '.rs', 'file'), ...functions(name)])
  await page.goto('/')
  await page.locator('input[type=file]').setInputFiles({
    name: 'afar.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ version: 1, project: 'afar', nodes, edges: [call('a0', 'b0')] })),
  })
  await page.getByRole('button', { name: 'Full map' }).click()
  await page.locator('.full .react-flow').focus()
  const spoken = page.locator('.spoken')
  await page.keyboard.press('ArrowRight')
  await expect(spoken).toHaveText(/^\w\.rs · 60 symbols$/)
  const file = (await spoken.innerText())[0]
  await page.keyboard.press('Enter')
  await expect(page.locator('.inspector')).toContainText(file + '.rs')
  await expect.poll(() => page.locator('.zoom span').innerText().then(parseFloat)).toBeGreaterThan(50)
  await page.keyboard.press('ArrowRight')
  await expect(spoken).toHaveText(new RegExp('^' + file + '0 · function'))
  await page.keyboard.press('Escape')
  await expect(page.locator('.full')).not.toHaveAttribute('data-active', file + '.rs')
})
