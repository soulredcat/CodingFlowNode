import { settle, type Region } from './regions'

export type Slot = { key: string; rank: number; size: number; y: number; lane?: boolean }
export type Span = { from: string; to: string }
type Pair = { left: Slot; right: Slot }

const laneSize = 14

// Weigh crossings against the height of the map, because a tall map shrinks everything on screen.
function cost(pairs: Pair[], height: number) {
  let crossings = 0
  let length = 0
  pairs.forEach((a, i) => {
    length += Math.abs(a.left.y - a.right.y)
    for (const b of pairs.slice(i + 1)) {
      if (a.left.rank === b.left.rank && (a.left.y - b.left.y) * (a.right.y - b.right.y) < 0) crossings++
    }
  })
  return crossings * 60 + height + length / Math.max(1, pairs.length)
}

// Find the innermost region that holds both ends of each link.
function shared(root: Region) {
  const outside = new Map<Region, Region>()
  const home = new Map<string, Region>()
  const visit = (target: Region) => {
    for (const { key } of target.slots) home.set(key, target)
    for (const child of target.regions) {
      outside.set(child, target)
      visit(child)
    }
  }
  visit(root)
  return ({ from, to }: Span) => {
    const around = new Set<Region>()
    for (let at = home.get(from); at; at = outside.get(at)) around.add(at)
    let at = home.get(to)!
    while (!around.has(at)) at = outside.get(at)!
    return at
  }
}

// Links that skip a column reserve an empty lane there, so they never run behind an unrelated card.
export function arrange(root: Region, cards: Slot[], links: Span[], gap: number) {
  const byKey = new Map(cards.map((card) => [card.key, card]))
  const columns = new Map<number, Slot[]>()
  const place = (slot: Slot) => {
    if (!columns.has(slot.rank)) columns.set(slot.rank, [])
    columns.get(slot.rank)!.push(slot)
  }
  cards.forEach(place)
  const regionOf = shared(root)
  const pairs: Pair[] = []
  const lanes = links.map(({ from, to }, i) => {
    const source = byKey.get(from)!
    const target = byKey.get(to)!
    const step = Math.sign(target.rank - source.rank)
    if (!step) return []
    const lane: Slot[] = []
    for (let rank = source.rank + step; rank !== target.rank; rank += step) {
      const slot = { key: 'lane:' + i + ':' + rank, rank, size: laneSize, y: 0, lane: true }
      place(slot)
      lane.push(slot)
    }
    if (lane.length) regionOf(links[i]).slots.push(...lane)
    const chain = [source, ...lane, target]
    chain.slice(1).forEach((slot, k) => {
      pairs.push(step > 0 ? { left: chain[k], right: slot } : { left: slot, right: chain[k] })
    })
    return lane
  })

  const before = new Map<Slot, Slot[]>()
  const after = new Map<Slot, Slot[]>()
  const add = (map: Map<Slot, Slot[]>, key: Slot, value: Slot) => map.set(key, [...(map.get(key) ?? []), value])
  for (const { left, right } of pairs) {
    add(before, right, left)
    add(after, left, right)
  }
  const ranks = [...columns.keys()].sort((a, b) => a - b)
  const slots = [...columns.values()].flat()
  settle(root, gap)

  let best = { score: Infinity, y: slots.map((slot) => slot.y) }
  for (let pass = 0; pass < 12; pass++) {
    const forward = pass % 2 === 0
    for (const rank of forward ? ranks : ranks.toReversed()) {
      const wanted = columns.get(rank)!.map((slot) => {
        const near = forward ? before.get(slot) : after.get(slot)
        const linked = pass < 8 ? near : [...(before.get(slot) ?? []), ...(after.get(slot) ?? [])]
        return linked?.length ? linked.reduce((sum, { y }) => sum + y, 0) / linked.length : slot.y
      })
      columns.get(rank)!.forEach((slot, i) => (slot.y = wanted[i]))
      settle(root, gap)
    }
    const score = cost(pairs, root.bottom - root.top)
    if (score < best.score) best = { score, y: slots.map((slot) => slot.y) }
  }
  slots.forEach((slot, i) => (slot.y = best.y[i]))
  settle(root, gap)
  return lanes
}
