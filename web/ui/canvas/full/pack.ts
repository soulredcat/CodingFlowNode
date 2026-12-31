import { remainders } from '../../../domain/full'
import type { Answer, SymbolNode } from '../../../domain/model'
import { group, titleOf, type Area, type Grouping } from '../../../domain/groups'
import type { Box } from '../routing/paths'

export type Tile = Box & { node: SymbolNode; zone: Zone; more: boolean }
// A zone is a folder, file, class or named group. The grid is the part that holds its own tiles.
export type Zone = Box & {
  id: string
  title: string
  type: string
  depth: number
  bar: number
  grid?: Box
  parent?: Zone
  total: number
  // Its name may cover the contents while they are too small to read.
  cover: boolean
}
type Block = { width: number; height: number; place: (x: number, y: number, parent?: Zone) => void }

export const tileHeight = 30
const letter = 7.9
const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value))

// Drop each block onto the lowest free spot of a strip, starting with the tallest one. Gives up as soon as the
// strip gets higher than the limit.
function strip(blocks: Block[], width: number, gap: number, limit: number) {
  // The upper edge of everything placed so far: where each step starts and how high it is.
  const starts = [0, width + gap]
  const levels = [0, 0]
  const spots: { x: number; y: number }[] = []
  let [right, bottom] = [0, 0]
  for (const block of blocks) {
    const [wide, high] = [block.width + gap, block.height + gap]
    let [first, lowest] = [0, Infinity]
    for (let i = 0; i < levels.length - 1 && starts[i] + wide <= width + gap + 0.01; i++) {
      // Steps that are not lower than the best spot can be skipped without looking further.
      let y = 0
      for (let k = i; y < lowest && k < levels.length - 1 && starts[k] < starts[i] + wide - 0.01; k++)
        y = Math.max(y, levels[k])
      if (y < lowest) [first, lowest] = [i, y]
    }
    const x = starts[first]
    const end = x + wide
    let last = first
    while (last < levels.length - 1 && starts[last + 1] <= end + 0.01) last++
    const top = lowest + high
    // The block covers the steps below it, and the last one may stick out on the right.
    const rest = last < levels.length - 1
    starts.splice(first, last - first + (rest ? 1 : 0), ...(rest ? [x, end] : [x]))
    levels.splice(first, last - first + (rest ? 1 : 0), ...(rest ? [top, levels[last]] : [top]))
    spots.push({ x, y: lowest })
    right = Math.max(right, end - gap)
    bottom = Math.max(bottom, lowest + block.height)
    if (bottom >= limit) return
  }
  return { spots, width: right, height: bottom }
}

const factors = [0.6, 0.7, 0.8, 0.9, 1, 1.05, 1.1, 1.18, 1.27, 1.4, 1.6, 1.9]
// Try several widths and keep the one that appears largest on a screen of the given shape.
function pack(blocks: Block[], ratio: number, gap: number) {
  const order = blocks.toSorted((a, b) => b.height - a.height || b.width - a.width)
  const widest = Math.max(...order.map((block) => block.width))
  const area = order.reduce((sum, { width, height }) => sum + (width + gap) * (height + gap), 0)
  const ideal = Math.max(widest, Math.sqrt(area * ratio))
  let best: ReturnType<typeof strip> | undefined
  let score = Infinity
  for (const factor of blocks.length === 1 ? [1] : factors) {
    const attempt = strip(order, Math.max(widest, ideal * factor), gap, score)
    if (!attempt) continue
    const side = Math.max(attempt.width / ratio, attempt.height)
    if (side >= score) continue
    score = side
    best = attempt
  }
  return { ...best!, order, score }
}

// Every part can take several shapes. Start with the same shape for all of them, then change single parts for
// as long as that makes the whole smaller.
const shapes = [0.6, 1, 1.6, 2.6]
type Part = (ratio: number) => Block

function arrange(parts: Part[], ratio: number, gap: number) {
  const build = (picks: number[]) =>
    pack(
      parts.map((part, i) => part(shapes[picks[i]])),
      ratio,
      gap
    )
  let picks = parts.map(() => 0)
  let best = build(picks)
  const attempt = (next: number[]) => {
    const result = build(next)
    if (result.score >= best.score - 0.01) return
    best = result
    picks = next
  }
  for (let shape = 1; shape < shapes.length; shape++) attempt(parts.map(() => shape))
  if (parts.length > 1 && parts.length <= 14)
    for (let i = 0; i < parts.length; i++)
      for (let shape = 0; shape < shapes.length; shape++)
        if (picks[i] !== shape) attempt(picks.map((pick, k) => (k === i ? shape : pick)))
  return best
}

export function plan(graph: Answer, grouping: Grouping, ratio: number) {
  const nodes = [...graph.nodes, ...remainders(graph)]
  const symbols = new Map(nodes.map((n) => [n.id, n]))
  const { root } = group({ ...graph, nodes }, grouping, new Set(), Infinity)
  const tiles: Tile[] = []
  const zones: Zone[] = []

  // A part remembers the shapes it was asked for, because its surroundings try them again and again.
  const remember = (make: Part): Part => {
    const known = new Map<number, Block>()
    return (ratio) => {
      if (!known.has(ratio)) known.set(ratio, make(ratio))
      return known.get(ratio)!
    }
  }
  const grid = (ids: string[]): Part => {
    const items = ids.map((id) => symbols.get(id)!)
    const longest = Math.max(...items.map(({ label }) => label.length))
    const wide = clamp(longest * letter + 22, 92, 236)
    const gap = 8
    return (ratio) => {
      const ideal = Math.sqrt((ids.length * (tileHeight + gap) * ratio) / (wide + gap))
      const columns = clamp(Math.round(ideal), 1, ids.length)
      const width = columns * (wide + gap) - gap
      const height = Math.ceil(ids.length / columns) * (tileHeight + gap) - gap
      return {
        width,
        height,
        place: (x, y, zone) => {
          zone!.grid = { x, y, width, height }
          items.forEach((node, i) => {
            const at = {
              x: x + (i % columns) * (wide + gap),
              y: y + Math.floor(i / columns) * (tileHeight + gap),
            }
            tiles.push({ ...at, width: wide, height: tileHeight, node, zone: zone!, more: node.type === 'more' })
          })
        },
      }
    }
  }
  const zoneOf = (area: Area, depth: number): Part => {
    const parts = area.areas.map((child) => remember(zoneOf(child, depth + 1)))
    if (area.cards.length) parts.push(remember(grid(area.cards)))
    const size = Math.sqrt(parts.reduce((sum, part) => sum + part(1).width * part(1).height, 0))
    const gap = clamp(size * 0.022, 12, 46)
    const pad = depth ? clamp(size * 0.018, 11, 40) : 0
    // Titles grow with their zone, so the names of large parts can be read before their contents.
    const bar = depth ? clamp(size * 0.08, 30, 190) : 0
    const title = titleOf(area.names)
    const least = depth ? Math.min(title.length * letter + 20, 220) : 0
    return (ratio) => {
      const inner = arrange(parts, ratio, gap)
      const width = Math.max(inner.width, least) + pad * 2
      const height = inner.height + bar + pad
      return {
        width,
        height,
        place: (x, y, parent) => {
          const { id, type, total } = area
          const zone: Zone = { x, y, width, height, id, title, type, depth, bar, parent, total, cover: false }
          let file = parent
          while (file && file.type !== 'file') file = file.parent
          zone.cover = !file && (type === 'file' || (area.cards.length > 0 && type !== 'function'))
          zones.push(zone)
          inner.order.forEach((block, i) =>
            block.place(x + pad + inner.spots[i].x, y + bar + inner.spots[i].y, zone)
          )
        },
      }
    }
  }
  if (!nodes.length) return { tiles, zones, width: 1, height: 1 }
  const whole = zoneOf(root, 0)(ratio)
  whole.place(0, 0)
  return { tiles, zones, width: whole.width, height: whole.height }
}
export type Plan = ReturnType<typeof plan>
