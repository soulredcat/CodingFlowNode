import { test, expect } from '@playwright/test'
import { full, remainders, unpack } from '../web/domain/full'
import { tintGroups } from '../web/domain/groups'
import type { Answer, Relation, SymbolNode } from '../web/domain/model'
import { plan } from '../web/ui/canvas/full/pack'

const empty: Answer = { nodes: [], edges: [], areas: [], path: [], distances: {}, more: '', partial: false }
function read(nodes: SymbolNode[], edges: Relation[] = [], id = '') {
  const known = new Map(nodes.map((n) => [n.id, n]))
  return unpack({ ...empty, ...full({ all: nodes, get: (id) => known.get(id)!, edges }, { op: 'full', id }) })
}
// The same numbers on every run.
function random(seed: number) {
  let state = seed
  return (below: number) => (state = (state * 1103515245 + 12345) % 2147483648) % below
}
function project(seed: number, size: number) {
  const next = random(seed)
  return Array.from({ length: size }, (_, i): SymbolNode => ({
    id: 'n' + i,
    label: 'n' + i + 'x'.repeat(next(30)),
    type: ['folder', 'file', 'function', 'class'][next(4)],
    ...(i && next(10) ? { parent: 'n' + next(next(2) ? i : Math.ceil(i / 5)) } : {}),
    ...(next(12) ? {} : { group: ['engine', 'db/rows', 'engine/cache'][next(3)] }),
  }))
}
type Box = { x: number; y: number; width: number; height: number }
const slack = 0.01
const apart = (a: Box, b: Box) =>
  a.x + a.width <= b.x + slack ||
  b.x + b.width <= a.x + slack ||
  a.y + a.height <= b.y + slack ||
  b.y + b.height <= a.y + slack
const inside = (a: Box, b: Box) =>
  a.x >= b.x - slack &&
  a.y >= b.y - slack &&
  a.x + a.width <= b.x + b.width + slack &&
  a.y + a.height <= b.y + b.height + slack

test('the full map keeps every symbol inside its part without overlaps', () => {
  let filled = 0
  for (let seed = 1; seed <= 60; seed++) {
    const graph = read(project(seed, 3 + ((seed * 7) % 160)))
    const { tiles, zones, width, height } = plan(graph, seed % 2 ? 'named' : 'folder', 1.5)
    expect(tiles.map(({ node }) => node.id).sort()).toEqual(graph.nodes.map(({ id }) => id).sort())
    const contents = new Map<Box, Box[]>()
    const put = (part: Box, item: Box) => contents.set(part, [...(contents.get(part) ?? []), item])
    for (const tile of tiles) put(tile.zone, tile)
    for (const zone of zones) if (zone.parent) put(zone.parent, zone)
    for (const [part, items] of contents) {
      expect(items.every((item) => inside(item, part))).toBe(true)
      expect(items.every((a, i) => items.slice(i + 1).every((b) => apart(a, b)))).toBe(true)
    }
    filled += tiles.reduce((sum, tile) => sum + tile.width * tile.height, 0) / (width * height)
  }
  expect(filled / 60).toBeGreaterThan(0.25)
})

test('the full map takes the shape of the screen', () => {
  const nodes = Array.from({ length: 12 }, (_, file): SymbolNode[] => [
    { id: 'f' + file, label: 'file' + file, type: 'file' },
    ...Array.from({ length: 20 }, (_, i) => ({
      id: `f${file}s${i}`,
      label: 'symbol' + i,
      type: 'function',
      parent: 'f' + file,
    })),
  ]).flat()
  for (const ratio of [0.7, 1, 1.6, 2.4]) {
    const { width, height } = plan(read(nodes), 'folder', ratio)
    expect(width / height / ratio).toBeGreaterThan(0.75)
    expect(width / height / ratio).toBeLessThan(1.34)
  }
})

test('symbols that do not fit are counted where they belong and keep their links and color', () => {
  const nodes: SymbolNode[] = [
    { id: 'one', label: 'one', type: 'folder' },
    { id: 'two', label: 'two', type: 'folder' },
    ...Array.from({ length: 2990 }, (_, i) => ({ id: 'a' + i, label: 'a', type: 'function', parent: 'one' })),
    ...Array.from({ length: 40 }, (_, i) => ({ id: 'b' + i, label: 'b', type: 'function', parent: 'two' })),
    { id: 'z', label: 'z', type: 'function' },
  ]
  const call = (from: string, to: string) => ({
    id: from + to,
    from,
    to,
    type: 'calls',
    label: '',
    evidence: 'exact',
  })
  const graph = read(nodes, [call('a0', 'b39'), call('a0', 'b38'), call('b38', 'b39'), call('one', 'z')])
  expect(graph.nodes.length + graph.areas.length).toBe(3000)
  expect(graph.hidden).toEqual({ two: 33 })
  expect(graph.edges.map(({ from, to, count }) => [from, to, count])).toContainEqual(['a0', 'two', 2])

  const [first] = remainders({ ...graph, hidden: { two: 40 } })
  const tints = tintGroups({ ...graph, nodes: [first] }, 'folder', { tones: new Map(), places: new Map() })
  expect(tints.levels.has('two')).toBe(true)
  expect(first.label).toBe('+40 more')
})
