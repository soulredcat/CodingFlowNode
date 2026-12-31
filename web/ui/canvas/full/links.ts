import { groupMembers } from '../../../domain/groups'
import type { Answer } from '../../../domain/model'
import type { Box } from '../routing/paths'
import type { Plan, Tile, Zone } from './pack'

export type Curve = { x1: number; y1: number; cx: number; cy: number; x2: number; y2: number; length: number }
export type Wire = { from: string; to: string; count: number; curve: Curve; source: Tile | Zone }

const middle = ({ x, y, width, height }: Box) => ({ x: x + width / 2, y: y + height / 2 })

// Where the straight way from the middle of a box to another point leaves that box.
function edgeOf(box: Box, to: { x: number; y: number }) {
  const from = middle(box)
  const [dx, dy] = [to.x - from.x, to.y - from.y]
  const reach = Math.min(
    1,
    box.width / 2 / Math.max(1e-6, Math.abs(dx)),
    box.height / 2 / Math.max(1e-6, Math.abs(dy))
  )
  return { x: from.x + dx * reach, y: from.y + dy * reach }
}

// Bend every link to the same side, so a link and its way back never cover each other.
function curveOf(a: Box, b: Box): Curve {
  const [p, q] = [middle(a), middle(b)]
  const [dx, dy] = [q.x - p.x, q.y - p.y]
  const control = { x: (p.x + q.x) / 2 - dy * 0.16, y: (p.y + q.y) / 2 + dx * 0.16 }
  const [start, end] = [edgeOf(a, control), edgeOf(b, control)]
  const length =
    Math.hypot(control.x - start.x, control.y - start.y) + Math.hypot(end.x - control.x, end.y - control.y)
  return { x1: start.x, y1: start.y, cx: control.x, cy: control.y, x2: end.x, y2: end.y, length }
}

export function pointOn({ x1, y1, cx, cy, x2, y2 }: Curve, t: number) {
  const s = 1 - t
  return { x: s * s * x1 + 2 * s * t * cx + t * t * x2, y: s * s * y1 + 2 * s * t * cy + t * t * y2 }
}

const titleBox = ({ x, y, width, bar }: Zone): Box => ({ x, y, width, height: bar })
export const isZone = (item: Tile | Zone): item is Zone => 'bar' in item
const zoneAt = (item: Tile | Zone) => (isZone(item) ? item : item.zone)

// Links between symbols, and the same links combined between the zones around those symbols, level by level.
export function wire(graph: Answer, { tiles, zones }: Plan) {
  const anchors = new Map<string, Tile | Zone>()
  for (const tile of tiles) if (!tile.more) anchors.set(tile.node.id, tile)
  for (const zone of zones) anchors.set(zone.id, zone)
  // A folder without its own zone, for example inside a named group, is anchored where its contents are.
  const around = new Map(graph.areas.map((n) => [n.id, n.parent]))
  for (const { node, zone } of tiles) {
    for (let at = node.parent; at; at = around.get(at)) if (!anchors.has(at)) anchors.set(at, zone)
  }
  const encloses = (outer: Tile | Zone, inner: Tile | Zone) => {
    if (!isZone(outer)) return false
    for (let at: Zone | undefined = zoneAt(inner); at; at = at.parent) if (at === outer) return true
    return false
  }
  const boxOf = (item: Tile | Zone) => (isZone(item) ? titleBox(item) : item)

  const symbols: Wire[] = []
  const ends: { a: Tile | Zone; b: Tile | Zone; count: number }[] = []
  for (const { from, to, count = 1 } of graph.edges) {
    const [a, b] = [anchors.get(from), anchors.get(to)]
    if (!a || !b || a === b) continue
    symbols.push({ from, to, count, curve: curveOf(boxOf(a), boxOf(b)), source: a })
    ends.push({ a, b, count })
  }
  // Each level combines the links between the zones of one depth. The last one reaches every zone.
  const lift = (item: Tile | Zone, depth: number) => {
    let at = zoneAt(item)
    if (!at.depth) return item
    while (at.depth > depth) at = at.parent!
    return at
  }
  const keyOf = (item: Tile | Zone) => (isZone(item) ? item.id : item.node.id)
  const deepest = Math.max(0, ...zones.map((zone) => zone.depth))
  const levels = Array.from({ length: deepest }, (_, i) => {
    const bundles = new Map<string, { a: Tile | Zone; b: Tile | Zone; count: number }>()
    for (const { a, b, count } of ends) {
      const [here, there] = [lift(a, i + 1), lift(b, i + 1)]
      if (here === there || encloses(here, there) || encloses(there, here)) continue
      const key = keyOf(here) + '\n' + keyOf(there)
      const known = bundles.get(key)
      if (known) known.count += count
      else bundles.set(key, { a: here, b: there, count })
    }
    const area = (item: Tile | Zone) => (isZone(item) && item.depth <= i + 1 && item.grid) || item
    return Array.from(bundles.values(), ({ a, b, count }): Wire => ({
      from: keyOf(a),
      to: keyOf(b),
      count,
      curve: curveOf(area(a), area(b)),
      source: a,
    })).sort((x, y) => y.count - x.count)
  })
  return { symbols, levels, anchors }
}
export type Wires = ReturnType<typeof wire>

// The symbols a selection stands for: itself, and everything inside it when it holds others.
export function members(graph: Answer, id: string) {
  if (id.startsWith('group:')) return new Set(groupMembers(graph, id).map((n) => n.id))
  const found = new Set([id])
  const around = new Map(graph.areas.map((n) => [n.id, n.parent]))
  for (const n of [...graph.areas, ...graph.nodes])
    for (let at = n.parent; at; at = around.get(at))
      if (at === id) {
        found.add(n.id)
        break
      }
  return found
}

// The tile under a point, or else the innermost zone.
export function hit({ tiles, zones }: Plan, x: number, y: number): Tile | Zone | undefined {
  const inside = (box: Box) => x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height
  return tiles.find(inside) ?? zones.findLast((zone) => zone.depth > 0 && inside(zone))
}
