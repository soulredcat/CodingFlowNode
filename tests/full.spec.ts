import { test, expect, type Page } from '@playwright/test'

const item = (id: string, type: string, parent?: string, more = {}) => ({ id, label: id, type, parent, ...more })
const call = (from: string, to: string) => ({ from, to, type: 'calls', evidence: 'exact' })
const functions = (file: string, count: number) =>
  Array.from({ length: count }, (_, i) => item(file[0] + i + '()', 'function', file))
const project = {
  version: 1,
  project: 'city',
  nodes: [
    item('src', 'folder'),
    item('a.rs', 'file', 'src', { group: 'engine' }),
    item('b.rs', 'file', 'src', { group: 'db' }),
    ...functions('a.rs', 30),
    ...functions('b.rs', 30),
    item('main()', 'function', undefined, { tags: ['entry'] }),
  ],
  edges: [
    call('main()', 'a0()'),
    call('a0()', 'a1()'),
    call('a0()', 'b0()'),
    call('a2()', 'b0()'),
    call('b0()', 'b1()'),
    call('b2()', 'b3()'),
    call('main()', 'b.rs'),
  ],
}
async function open(page: Page, map: unknown = project) {
  await page.goto('/')
  await page.locator('input[type=file]').setInputFiles({
    name: 'city.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(map)),
  })
  await page.getByRole('button', { name: 'Full map' }).click()
  await expect(page.locator('.full')).toBeVisible()
}
const full = (page: Page) => page.locator('.full')
async function find(page: Page, name: string) {
  await page.keyboard.press('Control+k')
  await page.locator('dialog input').fill(name)
  await page.locator('.matches button').first().click()
}
// Selecting from the search centers the symbol, so its box ends up in the middle of the map.
async function middle(page: Page) {
  await page.waitForTimeout(600)
  const box = (await full(page).boundingBox())!
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}
const zoom = async (page: Page) => parseInt(await page.locator('.zoom span').innerText())

test('the full map shows every symbol and link of the project at once', async ({ page }) => {
  await open(page)
  await expect(page.getByRole('heading', { name: 'Full map' })).toBeVisible()
  await expect(page.getByText('64 symbols · 7 links', { exact: true })).toBeVisible()
  await expect(page.getByRole('img', { name: 'Full map with 64 symbols and 7 links' })).toBeVisible()
  await expect(page.locator('.route-keys button')).toHaveText(['engine', 'db'])
  const painted = await page
    .locator('.full canvas')
    .first()
    .evaluate((canvas: HTMLCanvasElement) => {
      const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height)
      const colors = new Set<number>()
      for (let i = 0; i < data.length; i += 4)
        if (data[i + 3]) colors.add((data[i] << 16) | (data[i + 1] << 8) | data[i + 2])
      return colors.size
    })
  expect(painted).toBeGreaterThan(50)
})

test('search flies to a symbol and brings out its own links', async ({ page }) => {
  await open(page)
  const before = await zoom(page)
  await find(page, 'b0()')
  await expect(full(page)).toHaveAttribute('data-active', 'b0()')
  await expect(full(page)).toHaveAttribute('data-links', '3')
  await expect(page.locator('.symbol h2')).toHaveText('b0()')
  await expect.poll(() => zoom(page)).toBeGreaterThan(Math.max(84, before - 1))
  const at = await middle(page)
  await page.mouse.move(at.x, at.y)
  await expect(page.locator('.full-tip')).toHaveText('b0()function · 2 incoming · 1 outgoing')

  await page.locator('.related').last().getByRole('button').first().click()
  await expect(full(page)).toHaveAttribute('data-active', 'b1()')
  await page.mouse.move(at.x, at.y + 1)
  await expect(page.locator('.full-tip b')).toHaveText('b1()', { timeout: 3000 })

  // A resting pointer does not take the highlight away from the symbol that was just chosen.
  await page.mouse.move(at.x, at.y + 32)
  await expect(full(page)).not.toHaveAttribute('data-active', 'b1()')
  await page.keyboard.press('Control+k')
  await page.locator('dialog input').fill('a2()')
  await expect(page.locator('.matches button').first()).toContainText('a2()')
  await page.keyboard.press('Enter')
  await page.waitForTimeout(700)
  await expect(full(page)).toHaveAttribute('data-active', 'a2()')

  // Going back flies to the previous symbol, wherever the pointer rests.
  await page.mouse.move(at.x, at.y + 33)
  await expect(full(page)).not.toHaveAttribute('data-active', 'a2()')
  await page.keyboard.press('Alt+ArrowLeft')
  await page.waitForTimeout(700)
  await expect(full(page)).toHaveAttribute('data-active', 'b1()')
})

test('a click selects on the map and a double click opens the focus map', async ({ page }) => {
  await open(page)
  await find(page, 'a2()')
  const at = await middle(page)
  await page.mouse.click(at.x, at.y)
  await expect(page.locator('.symbol h2')).toHaveText('a2()')
  await page.mouse.dblclick(at.x, at.y)
  await expect(page.getByRole('heading', { name: 'Symbol focus' })).toBeVisible()
  await expect(page.locator('.card strong')).toHaveText(['a2()', 'b0()'])
  await page.getByTitle('Back').click()
  await expect(full(page)).toBeVisible()
  await page.getByRole('button', { name: 'Map', exact: true }).click()
  await expect(page.locator('.card')).not.toHaveCount(0)
})

test('the legend and folders select everything inside them', async ({ page }) => {
  await open(page)
  await page.getByTitle('Highlight engine').click()
  await expect(full(page)).toHaveAttribute('data-links', '4')
  await page.getByTitle('Highlight db').click()
  await expect(full(page)).toHaveAttribute('data-links', '5')
  await page.getByTitle('Highlight db').click()
  await expect(full(page)).toHaveAttribute('data-links', '7')
  await page.getByLabel('Group by').selectOption('folder')
  await find(page, 'b.rs')
  await expect(full(page)).toHaveAttribute('data-links', '5')
})

test('moving beads follow the selected links and can be paused', async ({ page }) => {
  await open(page)
  const beads = page.locator('.full canvas').nth(1)
  const count = () =>
    beads.evaluate((canvas: HTMLCanvasElement) => {
      const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height)
      let seen = 0
      for (let i = 3; i < data.length; i += 4) if (data[i]) seen++
      return seen
    })
  await expect.poll(count).toBeGreaterThan(20)
  await page.getByTitle('Pause flow').click()
  await expect.poll(count).toBe(0)
})

test('a project that does not fit counts what is missing and opens it by part', async ({ page }) => {
  const nodes = [item('one', 'folder'), item('two', 'folder')]
  for (const folder of ['one', 'two'])
    for (let i = 0; i < 1800; i++) nodes.push(item(folder + String(i).padStart(4, '0'), 'function', folder))
  await open(page, { version: 1, project: 'huge', nodes, edges: [call('one0000', 'two1799')] })
  await expect(page.getByText('3,000 symbols · 1 link · 602 more inside', { exact: true })).toBeVisible()
  await find(page, 'two1799')
  await expect(page.getByRole('heading', { name: 'Symbol focus' })).toBeVisible()
  await page.getByTitle('Back').click()
  await find(page, 'two')
  await page.getByRole('button', { name: 'Full map of this part' }).click()
  await expect(page.getByText('1,800 symbols · 0 links', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Whole project' }).click()
  await expect(page.getByText('602 more inside')).toBeVisible()
})
