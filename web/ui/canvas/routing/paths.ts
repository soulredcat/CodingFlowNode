import type { Slot, Span } from './layers'

export type Point = { x: number; y: number }
export type Drawing = { path: string; spot: Point }
type Leg = { path: string; at: (t: number) => Point }
type Box = { x: number; y: number; width: number; height: number }
type End = { link: number; side: 'left' | 'right'; card: Slot; aim: number; order: number; y: number }
type Frame = { width: number; pitch: number; stepped: boolean }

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

function placeLabels(legs: Leg[][], sizes: number[], ends: [End, End][], cards: Box[], tips: Point[]) {
  const samples = legs.map((parts) => parts.flatMap((leg) => Array.from({ length: 17 }, (_, i) => leg.at(i / 16))))
  const blocked = cards.concat(
    tips.map((tip, i) => ({
      x: ends[i][1].side === 'left' ? tip.x - arrow : tip.x,
      y: tip.y - 7,
      width: arrow,
      height: 14,
    }))
  )
  const all = ends.flat()
  const crowd = (end: End) => all.filter((e) => e.card === end.card && e.side === end.side).length
  return legs.map((parts, i) => {
    const difference = crowd(ends[i][0]) - crowd(ends[i][1])
    const ideal = difference > 0 ? 0.78 : difference < 0 ? 0.22 : 0.5
    let best = { cost: Infinity, spot: parts[0].at(0.5), box: cards[0] }
    if (!sizes[i]) return best.spot
    for (let step = 1; step < 32; step++) {
      const position = (step / 32) * parts.length
      const index = Math.min(parts.length - 1, Math.floor(position))
      const spot = parts[index].at(position - index)
      const box = { x: spot.x - sizes[i] / 2 - 2, y: spot.y - 12, width: sizes[i] + 4, height: 24 }
      const covered = samples.filter((points, k) => k !== i && points.some((p) => within(p, box))).length
      const cost =
        blocked.filter((item) => touches(box, item)).length * 1000 + covered * 0.2 + Math.abs(step / 32 - ideal)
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
  { width, pitch, stepped }: Frame
): Drawing[] {
  const byKey = new Map(cards.map((card) => [card.key, card]))
  const gutter = pitch - width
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

  const point = ({ card, side, y }: End): Point => ({ x: card.rank * pitch + (side === 'right' ? width : 0), y })
  const bends = new Map<string, number[]>()
  ends.forEach(([, { card, side }], i) => {
    const key = String(side === 'left' ? card.rank - 1 : card.rank)
    bends.set(key, [...(bends.get(key) ?? []), i])
  })
  const legs = ends.map(([source, target], i): Leg[] => {
    const start = point(source)
    const stop = point(target)
    if (source.card.rank === target.card.rank) {
      const bulge = Math.min(gutter * 0.9, 44 + Math.abs(stop.y - start.y) * 0.12)
      // The curve peaks at three quarters of the bulge, where the label needs to clear the card.
      return [curve(start, stop, Math.max(bulge, (labelWidth(labels[i]) / 2 + 8) / 0.75))]
    }
    if (stepped) {
      const shared = bends.get(String(target.side === 'left' ? target.card.rank - 1 : target.card.rank))!
      const shift = (shared.indexOf(i) - (shared.length - 1) / 2) * Math.min(12, 32 / shared.length)
      return [elbow(start, stop, stop.x + (target.side === 'left' ? -gutter / 2 : gutter / 2) + shift)]
    }
    const parts: Leg[] = []
    let here = start
    for (const lane of lanes[i]) {
      const near = { x: lane.rank * pitch + (source.side === 'right' ? 0 : width), y: lane.y }
      const far = { x: lane.rank * pitch + (source.side === 'right' ? width : 0), y: lane.y }
      parts.push(curve(here, near), line(near, far))
      here = far
    }
    return parts.concat(curve(here, stop))
  })
  const spots = placeLabels(
    legs,
    labels.map(labelWidth),
    ends,
    cards.map(({ rank, y, size }) => ({ x: rank * pitch, y: y - size / 2, width, height: size })),
    ends.map(([, end]) => point(end))
  )
  return legs.map((parts, i) => {
    const start = point(ends[i][0])
    return { path: 'M' + start.x + ' ' + start.y + parts.map((leg) => leg.path).join(''), spot: spots[i] }
  })
}
