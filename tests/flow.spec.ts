import { test, expect, type Page } from '@playwright/test'

const link = (from: string, to: string) => ({ from, to, type: 'calls', evidence: 'inferred' })

async function open(page: Page, edges: ReturnType<typeof link>[]) {
  const names = [...new Set(edges.flatMap(({ from, to }) => [from, to]))]
  const nodes = names.map((id, i) => ({
    id,
    label: id + '()',
    type: 'function',
    file: id + '.rs',
    tags: i ? [] : ['entry'],
  }))
  await page.goto('/')
  await page.locator('input[type=file]').setInputFiles({
    name: 'flow.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ version: 1, project: 'flow', nodes, edges })),
  })
  await expect(page.locator('.card').first()).toBeVisible()
}

// Watches the canvas for a while. Reports how its paint moves and whether it ever covers the given elements.
const watch = (page: Page, avoid: string, only = '') =>
  page.evaluate(
    async ([avoid, only]) => {
      const canvas = document.querySelector<HTMLCanvasElement>('canvas.flow')!
      const ctx = canvas.getContext('2d')!
      const frame = canvas.getBoundingClientRect()
      const painted = ({ left, top, width, height }: DOMRect, inset = 0) => {
        const scale = canvas.width / frame.width
        const [w, h] = [(width - inset * 2) * scale, (height - inset * 2) * scale]
        const at = [(left - frame.left + inset) * scale, (top - frame.top + inset) * scale]
        const { data, width: row } = ctx.getImageData(at[0], at[1], w, h)
        const found: number[] = []
        for (let i = 3; i < data.length; i += 4) if (data[i] > 40) found.push(((i - 3) / 4) % row)
        return found
      }
      const boxes = Array.from(document.querySelectorAll(avoid), (item) => item.getBoundingClientRect())
      // Middle of every separate bead, from left to right.
      const beads = (columns: number[]) => {
        const groups: number[][] = []
        for (const x of [...new Set(columns)].sort((a, b) => a - b)) {
          if (x - (groups.at(-1)?.at(-1) ?? -9) > 2) groups.push([])
          groups.at(-1)!.push(x)
        }
        return groups.map((group) => (group[0] + group.at(-1)!) / 2)
      }
      let [covered, seen, forward, back] = [0, 0, 0, 0]
      let last: number[] = []
      for (let i = 0; i < 90; i++) {
        await new Promise(requestAnimationFrame)
        for (const box of boxes) covered += painted(box, 1).length
        const area = only ? document.querySelector(only)!.getBoundingClientRect() : frame
        const columns = painted(area)
        seen += columns.length
        const now = beads(columns)
        for (const x of now) {
          const before = last.filter((other) => Math.abs(other - x) < 12)
          if (before.length !== 1 || before[0] === x) continue
          if (before[0] < x) forward++
          else back++
        }
        last = now
      }
      return { covered, seen, forward, back }
    },
    [avoid, only]
  )

test('beads move from the caller to the called symbol', async ({ page }) => {
  await open(page, [link('start', 'finish')])
  const { seen, forward, back } = await watch(page, '.card')
  expect(seen).toBeGreaterThan(0)
  expect(forward).toBeGreaterThan(back * 3)
})

test('beads never cover cards or labels', async ({ page }) => {
  const callers = ['a', 'b', 'c', 'd', 'e'].map((name) => link('hub', name))
  await open(page, [...callers, ...callers, link('a', 'b'), link('b', 'e'), link('e', 'hub')])
  await page.getByLabel('Distance').selectOption('2')
  await expect(page.locator('.card')).toHaveCount(6)
  await page.waitForTimeout(400)
  const { covered, seen } = await watch(page, '.card, .react-flow__edge-textbg')
  expect(seen).toBeGreaterThan(0)
  expect(covered).toBe(0)
})

test('pointing at a card keeps the flow on its own links', async ({ page }) => {
  await open(page, [link('hub', 'near'), link('hub', 'far')])
  const edge = '.react-flow__edge[aria-label^="hub() → far()"] .react-flow__edge-path'
  expect((await watch(page, '.card', edge)).seen).toBeGreaterThan(0)
  await page.locator('.card').filter({ hasText: 'near()' }).hover()
  await page.waitForTimeout(100)
  const far = await watch(page, '.card', edge)
  const all = await watch(page, '.card')
  expect(all.seen).toBeGreaterThan(0)
  expect(far.seen).toBeLessThan(all.seen / 4)
})

test('the flow can be paused, and the choice is kept', async ({ page }) => {
  await open(page, [link('start', 'finish')])
  await page.getByTitle('Pause flow').click()
  await expect(page.locator('canvas.flow')).toHaveCount(0)
  await open(page, [link('start', 'finish')])
  await expect(page.locator('canvas.flow')).toHaveCount(0)
  await page.getByTitle('Play flow').click()
  expect((await watch(page, '.card')).seen).toBeGreaterThan(0)
})

test('the flow respects the reduced motion setting', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await open(page, [link('start', 'finish')])
  await expect(page.locator('canvas.flow')).toHaveCount(0)
  await expect(page.getByTitle('Pause flow')).toHaveCount(0)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await expect(page.locator('canvas.flow')).toHaveCount(1)
})
