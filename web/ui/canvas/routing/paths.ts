import type { Slot, Span } from './layers'

export type Point = { x: number; y: number }
export type Drawing = { path: string; spot: Point }
type Leg = { path: string; at: (t: number) => Point }
export type Box = { x: number; y: number; width: number; height: number }
type End = { link: number; side: 'left' | 'right'; card: Slot; aim: number; order: number; y: number }
// Column positions, plus the room that area borders take on either side of each column.
export type Frame = { width: number; x: number[]; left: number[]; right: number[]; stepped: boolean }

const arrow = 18
export const labelWidth = (label: string) => (label ? label.length * 7 + 14 : 0)

function curve(a: Point, b: Point, bulge = 0): Leg {
  const reach = (b.x - a.x) / 2
  const c1 = { x: a.x + (bulge || reach), y: a.y }
  const c2 = { x: b.x + (bulge || -reach), y: b.y }
  return {
    path: 'C' + [c1, c2, b].map((p) => p.x + ' ' + p.y).join(' '),
    at: (t) => {
      const mix = (axis: 'x' | 'y') =>
        (1 - t) ** 3 * a[axis] +
        3 * (1 - t) ** 2 * t * c1[axis] +
        3 * (1 - t) * t ** 2 * c2[axis] +
        t ** 3 * b[axis]
      return { x: mix('x'), y: mix('y') }
    },
  }
}

function line(a: Point, b: Point): Leg {
  return {
    path: 'L' + b.x + ' ' + b.y,
    at: (t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }),
  }
}

function elbow(a: Point, b: Point, x: number): Leg {
  const height = Math.abs(b.y - a.y)
  if (height < 1) return line(a, b)
  const radius = Math.min(10, height / 2)
  const across = Math.sign(b.x - a.x) * radius
  const down = Math.sign(b.y - a.y) * radius
  const first = Math.abs(x - a.x)
  const total = first + height + Math.abs(b.x - x)
  return {
    path: [
      'H' + (x - across),
      'Q' + [x, a.y, x, a.y + down].join(' '),
      'V' + (b.y - down),
      'Q' + [x, b.y, x + across, b.y].join(' '),
      'H' + b.x,
    ].join(''),
    at: (t) => {
      const walked = t * total
      if (walked <= first) return { x: a.x + Math.sign(x - a.x) * walked, y: a.y }
      if (walked <= first + height) return { x, y: a.y + Math.sign(b.y - a.y) * (walked - first) }
      return { x: x + Math.sign(b.x - x) * (walked - first - height), y: b.y }
    },
  }
}

// Spread link ends along the card edge in the order of where they are heading.
function spread(ends: End[]) {
  const sides = new Map<string, End[]>()
  for (const end of ends) {
    const key = end.side + end.card.key
    if (!sides.has(key)) sides.set(key, [])
    sides.get(key)!.push(end)
  }
  for (const group of sides.values()) {
    group.sort((a, b) => a.aim - b.aim || a.order - b.order)
    const step = Math.min(22, (group[0].card.size - 22) / Math.max(1, group.length - 1))
    group.forEach((end, i) => (end.y = end.card.y + (i - (group.length - 1) / 2) * step))
  }
}

function touches(a: Box, b: Box) {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
}

function within({ x, y }: Point, box: Box) {
  return x > box.x && x < box.x + box.width && y > box.y && y < box.y + box.height
}

// Sample a route at even distances, so a label can slide along it whatever its shape.
function walk(legs: Leg[]) {
  const points = legs.flatMap((leg) => Array.from({ length: 17 }, (_, i) => leg.at(i / 16)))
  const distance = [0]
  for (let i = 1; i < points.length; i++)
    distance.push(distance[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y))
  const at = (t: number) => {
    const target = t * distance.at(-1)!
    const next = Math.max(
      1,
      distance.findIndex((d) => d >= target)
    )
    const span = distance[next] - distance[next - 1]
    const part = span ? (target - distance[next - 1]) / span : 0
    const [a, b] = [points[next - 1], points[next]]
    return { x: a.x + (b.x - a.x) * part, y: a.y + (b.y - a.y) * part }
  }
  return { points, at }
}

function placeLabels(legs: Leg[][], sizes: number[], ends: [End, End][], solid: Box[], tips: Point[]) {
  const routes = legs.map(walk)
  const blocked = solid.concat(
    tips.map((tip, i) => ({
      x: ends[i][1].side === 'left' ? tip.x - arrow : tip.x,
      y: tip.y - 7,
      width: arrow,
      height: 14,
    }))
  )
  const all = ends.flat()
  const crowd = (end: End) => all.filter((e) => e.card === end.card && e.side === end.side).length
  return routes.map(({ at }, i) => {
    const difference = crowd(ends[i][0]) - crowd(ends[i][1])
    const ideal = difference > 0 ? 0.78 : difference < 0 ? 0.22 : 0.5
    let best = { cost: Infinity, spot: at(0.5), box: solid[0] }
    if (!sizes[i]) return best.spot
    for (let step = 1; step < 40; step++) {
      const spot = at(step / 40)
      const box = { x: spot.x - sizes[i] / 2 - 2, y: spot.y - 12, width: sizes[i] + 4, height: 24 }
      const covered = routes.filter(({ points }, k) => k !== i && points.some((p) => within(p, box))).length
      const cost =
        blocked.filter((item) => touches(box, item)).length * 1000 + covered * 0.2 + Math.abs(step / 40 - ideal)
      if (cost < best.cost) best = { cost, spot, box }
    }
    blocked.push(best.box)
    return best.spot
  })
}

export function draw(
  cards: Slot[],
  links: Span[],
  lanes: Slot[][],
  labels: string[],
  titles: Box[],
  { width, x, left, right, stepped }: Frame
): Drawing[] {
  const byKey = new Map(cards.map((card) => [card.key, card]))
  const ends = links.map(({ from, to }, link): [End, End] => {
    const source = byKey.get(from)!
    const target = byKey.get(to)!
    const forward = source.rank <= target.rank
    const self = source === target
    const end = { link, order: link, y: 0 }
    return [
      {
        ...end,
        card: source,
        side: forward ? 'right' : 'left',
        aim: self ? source.y - 1 : (lanes[link][0] ?? target).y,
      },
      {
        ...end,
        card: target,
        side: source.rank < target.rank ? 'left' : 'right',
        aim: self ? source.y + 1 : (lanes[link].at(-1) ?? source).y,
      },
    ]
  })
  spread(ends.flat())

  const point = ({ card, side, y }: End): Point => ({ x: x[card.rank] + (side === 'right' ? width : 0), y })
  // Links only turn between the borders of neighboring areas, so they stay clear of titles.
  const open = (rank: number) => [x[rank] + width + right[rank], x[rank + 1] - left[rank + 1]]
  const cross = (a: Point, b: Point, rank: number): Leg[] => {
    const [near, far] = a.x < b.x ? open(rank) : open(rank).reverse()
    const from = { x: near, y: a.y }
    const to = { x: far, y: b.y }
    return [line(a, from), curve(from, to), line(to, b)]
  }
  const bends = new Map<string, number[]>()
  ends.forEach(([, { card, side }], i) => {
    const key = String(side === 'left' ? card.rank - 1 : card.rank)
    bends.set(key, [...(bends.get(key) ?? []), i])
  })
  const legs = ends.map(([source, target], i): Leg[] => {
    const start = point(source)
    const stop = point(target)
    const { rank } = source.card
    if (rank === target.card.rank) {
      const gutter = (x[rank + 1] ?? Infinity) - x[rank] - width
      const bulge = Math.min(gutter * 0.9, 44 + Math.abs(stop.y - start.y) * 0.12)
      // The curve peaks at three quarters of the bulge, where the label needs to clear the card.
      return [curve(start, stop, Math.max(bulge, (labelWidth(labels[i]) / 2 + 8) / 0.75))]
    }
    const forward = source.side === 'right'
    if (stepped) {
      const gap = forward ? target.card.rank - 1 : target.card.rank
      const peers = bends.get(String(gap))!
      const shift = (peers.indexOf(i) - (peers.length - 1) / 2) * Math.min(12, 32 / peers.length)
      return [elbow(start, stop, (open(gap)[0] + open(gap)[1]) / 2 + shift)]
    }
    const parts: Leg[] = []
    let here = start
    let column = rank
    for (const lane of lanes[i]) {
      const edges = [x[lane.rank], x[lane.rank] + width]
      const [near, far] = (forward ? edges : edges.reverse()).map((at) => ({ x: at, y: lane.y }))
      parts.push(...cross(here, near, Math.min(column, lane.rank)), line(near, far))
      here = far
      column = lane.rank
    }
    return parts.concat(cross(here, stop, Math.min(column, target.card.rank)))
  })
  const spots = placeLabels(
    legs,
    labels.map(labelWidth),
    ends,
    cards.map(({ rank, y, size }): Box => ({ x: x[rank], y: y - size / 2, width, height: size })).concat(titles),
    ends.map(([, end]) => point(end))
  )
  return legs.map((parts, i) => {
    const start = point(ends[i][0])
    return { path: 'M' + start.x + ' ' + start.y + parts.map((leg) => leg.path).join(''), spot: spots[i] }
  })
}
