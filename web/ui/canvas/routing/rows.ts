import type { Area } from '../../../domain/groups'
import { labelWidth, type Box, type Drawing, type Point } from './paths'
import { padding, titleHeight } from './regions'

type Link = { from: number; to: number; label: string }
type Part = Box & { area: Area; depth: number; key: string }
type Shape = { width: number; size: number; gutter: number }

const turn = 26
const lane = 56
// A usual canvas, and the zoom at which cards still show all their text.
const canvas = { width: 900, height: 600 }
const readable = 0.66

// The areas around every card, from the outside in.
export function chains(root: Area) {
  const found = new Map<string, Area[]>()
  const visit = (area: Area, chain: Area[]) => {
    for (const card of area.cards) found.set(card, chain)
    for (const child of area.areas) visit(child, [...chain, child])
  }
  visit(root, [])
  return found
}

function measure(around: Area[][], across: number, { width, size, gutter }: Shape) {
  const left = Array<number>(across).fill(0)
  const right = Array<number>(across).fill(0)
  const deepest: number[] = []
  around.forEach((chain, i) => {
    const column = i % across
    const row = (i - column) / across
    const shared = (other?: Area[]) => chain.filter((area, depth) => other?.[depth] === area).length
    const before = column ? shared(around[i - 1]) : 0
    const after = column < across - 1 ? shared(around[i + 1]) : 0
    left[column] = Math.max(left[column], (chain.length - before) * padding)
    right[column] = Math.max(right[column], (chain.length - after) * padding)
    deepest[row] = Math.max(deepest[row] ?? 0, chain.length)
  })
  const x = [0]
  for (let i = 1; i < across; i++) x[i] = x[i - 1] + width + right[i - 1] + gutter + left[i]
  const y = [0]
  for (let i = 1; i < deepest.length; i++)
    y[i] = y[i - 1] + size + deepest[i - 1] * padding + lane + deepest[i] * titleHeight
  const total = {
    width: x.at(-1)! + width + left[0] + right.at(-1)! + (y.length > 1 ? 2 * turn : 0),
    height: y.at(-1)! + size + deepest[0] * titleHeight + deepest.at(-1)! * padding,
  }
  const zoom = Math.min(canvas.width / total.width, canvas.height / total.height)
  return { across, x, y, left, right, deepest, zoom }
}
type Grid = ReturnType<typeof measure>

// A line with rounded corners through the given points.
function bend(points: Point[]) {
  const [start, ...rest] = points
  let path = 'M' + start.x + ' ' + start.y
  rest.forEach((corner, i) => {
    const [before, after] = [points[i], rest[i + 1]]
    if (!after) return (path += 'L' + corner.x + ' ' + corner.y)
    const near = (other: Point): Point => {
      const length = Math.hypot(other.x - corner.x, other.y - corner.y)
      const part = Math.min(12, length / 2) / (length || 1)
      return { x: corner.x + (other.x - corner.x) * part, y: corner.y + (other.y - corner.y) * part }
    }
    const [from, to] = [near(before), near(after)]
    path += 'L' + from.x + ' ' + from.y + 'Q' + [corner.x, corner.y, to.x, to.y].join(' ')
  })
  return path
}

// Boxes around neighboring cards of the same area. An area that a route enters twice gets one for each visit.
function enclose(around: Area[][], { across, x, y }: Grid, { width, size }: Shape) {
  const parts: Part[] = []
  const visits = new Map<string, number>()
  for (let row = 0; row < y.length; row++) {
    const from = row * across
    const chain = around.slice(from, from + across)
    for (let depth = 0; chain.some((areas) => areas.length > depth); depth++) {
      for (let first = 0; first < chain.length; first++) {
        const area = chain[first][depth]
        if (!area) continue
        let last = first
        while (chain[last + 1]?.[depth] === area) last++
        const levels = Math.max(...chain.slice(first, last + 1).map((areas) => areas.length)) - depth
        const start = x[first] - (chain[first].length - depth) * padding
        const end = x[last] + width + (chain[last].length - depth) * padding
        const visit = (visits.get(area.id) ?? 0) + 1
        visits.set(area.id, visit)
        parts.push({
          area,
          depth: depth + 1,
          key: 'a:' + area.id + (visit > 1 ? ' ' + visit : ''),
          x: start,
          y: y[row] - levels * titleHeight,
          width: end - start,
          height: size + levels * (titleHeight + padding),
        })
        first = last
      }
    }
  }
  return parts
}

// A route reads like text. Its steps run from left to right and continue at the start of the next row.
export function wrap(around: Area[][], links: Link[], width: number, size: number) {
  const widest = Math.max(0, ...links.map(({ label }) => labelWidth(label)))
  const shape = { width, size, gutter: Math.max(90, widest + 48) }
  const grids = around.map((_, i) => measure(around, i + 1, shape))
  // Use as few rows as stay readable, or else what shows best.
  const grid =
    grids.findLast(({ zoom }) => zoom >= readable) ??
    grids.reduce((best, next) => (next.zoom >= best.zoom ? next : best))
  const { across, x, y, left, right, deepest } = grid
  const place = (i: number): Point => ({ x: x[i % across], y: y[Math.floor(i / across)] })
  const drawings = links.map(({ from, to }, i): Drawing => {
    const peers = links.filter((link) => link.from === from)
    const shift = (peers.indexOf(links[i]) - (peers.length - 1) / 2) * Math.min(28, (size - 16) / peers.length)
    const [a, b] = [place(from), place(to)]
    const start = { x: a.x + width, y: a.y + size / 2 + shift }
    const stop = { x: b.x, y: b.y + size / 2 + shift }
    if (a.y === b.y) {
      const column = from % across
      const spot = { x: start.x + right[column] + shape.gutter / 2, y: start.y }
      return { path: bend([start, stop]), spot }
    }
    const row = Math.floor(from / across)
    const middle = a.y + size + deepest[row] * padding + lane / 2 + shift
    const [far, near] = [start.x + right[across - 1] + turn - shift / 3, stop.x - left[0] - turn - shift / 3]
    return {
      path: bend([
        start,
        { x: far, y: start.y },
        { x: far, y: middle },
        { x: near, y: middle },
        { x: near, y: stop.y },
        stop,
      ]),
      spot: { x: (far + near) / 2, y: middle },
    }
  })
  return { places: around.map((_, i) => place(i)), areas: enclose(around, grid, shape), drawings }
}
