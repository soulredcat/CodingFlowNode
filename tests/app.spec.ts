import { test, expect, type Page } from '@playwright/test'

const node = (id: string, parent?: string) => ({ id, label: id + '()', type: 'function', parent })
const link = (from: string, to: string, evidence = 'exact') => ({ from, to, evidence, type: 'calls' })
const map = {
  project: 'synthetic',
  version: 1,
  nodes: [
    { ...node('start'), tags: ['entry'] },
    node('middle'),
    node('finish'),
    { ...node('later'), status: 'planned' },
  ],
  edges: [link('start', 'middle'), link('middle', 'finish', 'inferred'), link('later', 'finish')],
}
async function open(page: Page, data: unknown) {
  await page.locator('input[type=file]').setInputFiles({
    name: 'test.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(data)),
  })
}
test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Open a code map' })).toBeVisible()
})
test('trace, inspect evidence, view impact, filter and go back', async ({ page }) => {
  await open(page, map)
  await expect(page.locator('.card')).toHaveCount(2)
  await page.getByText('Trace path', { exact: true }).click()
  await page.locator('dialog input').fill('finish')
  await page.locator('.matches button').filter({ hasText: 'finish()' }).click()
  await expect(page.locator('.card')).toHaveCount(3)
  await expect(page.locator('.react-flow__edge')).toHaveCount(2)
  await expect(page.locator('.timeline')).toContainText('Inferred')
  await page.locator('.timeline button').last().click()
  await page.getByText('Potential impact', { exact: true }).click()
  await expect(page.locator('tbody tr:has(td)')).toHaveCount(2)
  await page.getByText('Filters', { exact: true }).click()
  await page.getByLabel('Recorded evidence only').check()
  await page.getByText('Apply filters').click()
  await expect(page.locator('tbody tr:has(td)')).toHaveCount(0)
  await page.getByTitle('Back', { exact: true }).click()
  await expect(page.locator('tbody tr:has(td)')).toHaveCount(2)
})
test('retains the valid session after a failed load and never renders markup', async ({ page }) => {
  await open(page, { ...map, nodes: [{ ...node('safe'), label: '<img src=x onerror=alert(1)>' }], edges: [] })
  await expect(page.locator('.card')).toContainText('<img')
  await expect(page.locator('img')).toHaveCount(0)
  await open(page, { ...map, nodes: [node('a', 'b'), node('b', 'a')] })
  await expect(page.getByRole('alert')).toContainText('cycle')
  await expect(page.locator('.card')).toContainText('<img')
})
test('keyboard search, theme, planned scope, pin and table remain accessible', async ({ page }) => {
  await open(page, map)
  await page.getByTitle('Light theme').click()
  await page.getByText('Include planned', { exact: false }).click()
  await page.keyboard.press('Control+k')
  await page.locator('dialog input').fill('later')
  await expect(page.locator('.matches button')).toHaveCount(1)
  await page.keyboard.press('Enter')
  await expect(page.locator('.symbol h2')).toHaveText('later()')
  await page.getByTitle('Pin symbol').click()
  await page.getByText('Table', { exact: true }).click()
  await expect(page.locator('.table-area')).toContainText('finish()')
  await expect(page.getByTitle('Unpin')).toBeVisible()
})

test('same names expose their file and stale results cannot be selected', async ({ page }) => {
  await open(page, {
    ...map,
    nodes: [
      { ...node('first'), label: 'main()', file: 'one.rs' },
      { ...node('second'), label: 'main()', file: 'two.rs' },
      { ...node('third'), label: 'helper()', file: 'two.rs' },
    ],
    edges: [link('second', 'third')],
  })
  await expect(page.locator('.symbol h2')).toBeVisible()
  await page.keyboard.press('Control+k')
  await page.locator('dialog input').fill('main()')
  await page.locator('.matches button').filter({ hasText: 'two.rs' }).click()
  await expect(page.locator('.symbol h2')).toHaveText('main()')
  await page.getByText('Trace path', { exact: true }).click()
  await page.locator('dialog input').fill('helper()')
  await page.locator('.matches button').filter({ hasText: 'two.rs' }).click()
  await expect(page.locator('.timeline button b')).toHaveText(['main()', 'helper()'])
})

test('parent navigation works through nested directories', async ({ page }) => {
  const nodes = Array.from({ length: 90 }, (_, i) => ({
    id: String(i),
    label: 'dir-' + i,
    type: 'folder',
    ...(i ? { parent: String(i - 1) } : {}),
  }))
  await open(page, { ...map, nodes, edges: [] })
  await expect(page.locator('.symbol h2')).toBeVisible()
  await page.keyboard.press('Control+k')
  await page.locator('dialog input').fill('dir-89')
  await page.locator('.matches button').filter({ hasText: 'dir-89' }).click()
  await expect(page.locator('.symbol h2')).toHaveText('dir-89')
  await expect(page.getByRole('treeitem', { selected: true })).toHaveAttribute('aria-level', '90')
  await page.getByText('Go to parent').click()
  await expect(page.locator('.symbol h2')).toHaveText('dir-88')
})

test('call tree follows branches past three steps and distinguishes recursion and partial leaves', async ({
  page,
}) => {
  const nodes = Array.from({ length: 8 }, (_, i) => ({
    ...node(String(i)),
    file: 'module' + i + '.rs',
    label: 'run()',
    line: i + 1,
    summary: 'Handles command ' + i,
    tags: i ? [] : ['entry'],
  }))
  const edges = nodes.slice(1).map((item, i) => ({
    ...link(nodes[i].id, item.id, 'inferred'),
    label: 'Branch ' + (i + 1),
  }))
  await open(page, { ...map, nodes, edges: [...edges, link('6', '1')] })
  await page.getByRole('button', { name: 'Call tree' }).click()
  const dialog = page.getByRole('dialog', { name: 'Call tree' })
  for (let i = 1; i <= 7; i++) {
    await dialog
      .locator('.call-next')
      .filter({ hasText: 'Branch ' + i })
      .click()
    await expect(dialog.locator('.call-detail')).toContainText('Handles command ' + i)
    await expect(dialog.locator('[aria-current=step]')).toContainText('module' + i + '.rs:' + (i + 1))
  }
  await expect(dialog).toContainText('Other calls may exist')
  await dialog.getByTitle('Back one call').click()
  await dialog.getByText('Cycle to step 2', { exact: false }).click()
  await expect(dialog.locator('.call-trail button')).toHaveCount(2)
  await dialog.getByText('Focus on map').click()
  await expect(dialog).toHaveCount(0)
  await expect(page.locator('.symbol')).toContainText('module1.rs:2')
})

test('call sites remain separate and paginated, escape returns to the map', async ({ page }) => {
  await open(page, {
    ...map,
    edges: Array.from({ length: 68 }, (_, i) => ({ ...link('start', 'finish'), label: 'Site ' + (i + 1) })),
  })
  await page.getByRole('button', { name: 'Call tree' }).click()
  const dialog = page.getByRole('dialog', { name: 'Call tree' })
  await dialog.getByText('Load more calls').click()
  await expect(dialog.locator('.call-next')).toHaveCount(68)
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(page.locator('.symbol h2')).toHaveText('start()')
})

test('route colors distinguish steps, arrows and the inspected step in both themes', async ({ page }) => {
  await open(page, map)
  await page.getByText('Trace path', { exact: true }).click()
  await page.locator('dialog input').fill('finish')
  await page.locator('.matches button').filter({ hasText: 'finish()' }).click()
  await page.locator('.timeline button').nth(1).click()
  await expect(page.locator('.route-keys button')).toHaveText(['Start', 'Via', 'End'])
  await expect(page.locator('.card.active')).toHaveAttribute('data-role', 'Via')
  await expect(page.locator('.react-flow__edge-path')).toHaveCount(2)
  const colors = () =>
    page.evaluate(() => {
      const elements = (selector: string) => Array.from(document.querySelectorAll(selector))
      return {
        cards: elements('.card').map((e) => getComputedStyle(e).backgroundColor),
        titles: elements('.card .route-role').map((e) => getComputedStyle(e).color),
        steps: elements('.timeline button b').map((e) => getComputedStyle(e).color),
        lines: elements('.react-flow__edge-path').map((e) => getComputedStyle(e).stroke),
      }
    })
  const dark = await colors()
  await page.getByTitle('Light theme').click()
  const light = await colors()
  expect(light.cards).not.toEqual(dark.cards)
  for (const theme of [dark, light]) {
    expect(new Set(theme.cards).size).toBe(3)
    expect(new Set(theme.titles).size).toBe(3)
    expect(theme.steps).toEqual(theme.titles)
    expect(theme.lines).toEqual([theme.titles[0], theme.titles[2]])
  }
})

test('file colors group matching paths and preserve distinct paths with the same basename', async ({ page }) => {
  await open(page, {
    ...map,
    nodes: [
      { ...node('hub'), tags: ['entry'], file: 'a/main.rs' },
      { ...node('left'), file: 'a/main.rs' },
      { ...node('right'), file: 'b/main.rs' },
      { ...node('api'), type: 'external' },
    ],
    edges: [link('left', 'hub'), link('hub', 'right'), link('hub', 'api')],
  })
  const card = (name: string) => page.locator('.card').filter({ hasText: name + '()' })
  await expect(card('left')).toHaveAttribute('data-role', 'Incoming')
  await expect(card('hub')).toHaveAttribute('data-role', 'Focus')
  await expect(card('right')).toHaveAttribute('data-role', 'Outgoing')
  await expect(card('api')).toHaveAttribute('data-tone', 'amber')
  await page.getByLabel('Color by').selectOption('file')
  const key = page
    .getByRole('group', { name: 'Map colors' })
    .getByRole('button', { name: 'a/main.rs', exact: true })
  await expect(key).toBeVisible()
  const hub = await card('hub').getAttribute('data-tone')
  expect(await card('left').getAttribute('data-tone')).toBe(hub)
  expect(await card('right').getAttribute('data-tone')).not.toBe(hub)
  await key.click()
  await expect(key).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.react-flow__node.route-muted')).toHaveCount(2)
  await key.click()
  await expect(page.locator('.react-flow__node.route-muted')).toHaveCount(0)
  await card('right').hover()
  await expect(page.locator('.react-flow__edge.route-muted')).toHaveCount(2)
  await page.mouse.move(0, 0)
  await page.getByLabel('Color by').selectOption('role')
  await expect(page.locator('.react-flow__edge.route-muted')).toHaveCount(0)
})

test('cycles and external boundaries stay distinguishable in the map and call tree', async ({ page }) => {
  await open(page, {
    ...map,
    nodes: [{ ...node('entry'), tags: ['entry'] }, node('loop'), { ...node('api'), type: 'external' }],
    edges: [link('entry', 'loop'), link('loop', 'entry'), link('loop', 'api')],
  })
  await expect(page.locator('.card[data-role="Cycle"]')).toHaveAttribute('data-tone', 'rose')
  await page.getByRole('button', { name: 'Call tree' }).click()
  await page.locator('.call-next').filter({ hasText: 'loop()' }).click()
  await expect(page.locator('.call-next').filter({ hasText: 'Cycle to step' })).toHaveAttribute(
    'data-tone',
    'rose'
  )
  await expect(page.locator('.call-next').filter({ hasText: 'api()' })).toHaveAttribute('data-tone', 'amber')
})

test('role text stays legible on highlighted cards across the palette', async ({ page }) => {
  await open(page, map)
  const card = page.locator('.card.active')
  await expect(card).toBeVisible()
  for (const theme of ['Dark', 'Light']) {
    if (theme === 'Light') await page.getByTitle('Light theme').click()
    const ratios = await card.evaluate((element) => {
      const sample = element.cloneNode(true) as HTMLElement
      element.parentElement!.append(sample)
      const context = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!
      function luminance(color: string) {
        context.fillStyle = color
        context.fillRect(0, 0, 1, 1)
        const [r, g, b] = Array.from(context.getImageData(0, 0, 1, 1).data, (byte) => {
          const c = byte / 255
          return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
        })
        return 0.2126 * r + 0.7152 * g + 0.0722 * b
      }
      const result: Record<string, number> = {}
      for (const tone of ['blue', 'mint', 'violet', 'amber', 'rose', 'slate', 'cyan', 'orange', 'lime', 'pink']) {
        sample.dataset.tone = tone
        const ink = luminance(getComputedStyle(sample.querySelector('.route-role')!).color)
        const fill = luminance(getComputedStyle(sample).backgroundColor)
        result[tone] = (Math.max(ink, fill) + 0.05) / (Math.min(ink, fill) + 0.05)
      }
      sample.remove()
      return result
    })
    for (const [tone, ratio] of Object.entries(ratios))
      expect(ratio, theme + ' ' + tone).toBeGreaterThanOrEqual(4.5)
  }
})

test('licenses of the included projects can be read from both screens', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Licenses' }).click()
  const dialog = page.getByRole('dialog')
  // Interface, fonts and the native reader all contribute their own text.
  for (const [name, text] of [
    ['@xyflow/react', 'webkid GmbH'],
    ['jetbrains-mono', 'SIL OPEN FONT LICENSE'],
    ['rusqlite', 'The rusqlite developers'],
    ['scip', 'Apache License'],
  ]) {
    const entry = dialog.locator('details').filter({ hasText: name }).first()
    await entry.locator('summary').click()
    await expect(entry.locator('pre')).toContainText(text)
  }
  expect(await dialog.locator('details').count()).toBeGreaterThan(20)
  await page.getByTitle('Close').click()
  await expect(dialog).toHaveCount(0)

  const map = { version: 1, project: 'small', nodes: [{ id: 'a', label: 'a()', type: 'function' }], edges: [] }
  await page.locator('input[type=file]').setInputFiles({
    name: 'small.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(map)),
  })
  await page.locator('.filename').click()
  await page.getByRole('button', { name: 'Licenses' }).click()
  await expect(dialog.locator('details').first()).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
})
