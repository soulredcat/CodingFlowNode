export type Slot = { key: string; rank: number; size: number; y: number; lane?: boolean }
export type Span = { from: string; to: string }
type Pair = { left: Slot; right: Slot }

const laneSize = 14

function room(above: Slot, below: Slot, gap: number) {
  const space = above.lane && below.lane ? 2 : above.lane || below.lane ? 12 : gap
  return (above.size + below.size) / 2 + space
}

// Sort a column by wanted position, then find the closest positions that keep every slot apart.
function settle(column: Slot[], gap: number, wanted: (slot: Slot) => number) {
  const order = column
    .map((slot, index) => ({ slot, index, y: wanted(slot) }))
    .sort((a, b) => a.y - b.y || a.index - b.index)
  const offsets: number[] = []
  const blocks: { sum: number; count: number }[] = []
  order.forEach(({ slot, y }, i) => {
    offsets.push(i ? offsets[i - 1] + room(order[i - 1].slot, slot, gap) : 0)
    const block = { sum: y - offsets[i], count: 1 }
    while (blocks.length && blocks.at(-1)!.sum / blocks.at(-1)!.count >= block.sum / block.count) {
      const previous = blocks.pop()!
      block.sum += previous.sum
      block.count += previous.count
    }
    blocks.push(block)
  })
  let i = 0
  for (const { sum, count } of blocks) {
    for (const end = i + count; i < end; i++) {
      column[i] = order[i].slot
      column[i].y = sum / count + offsets[i]
    }
  }
}

function quality(pairs: Pair[]) {
  let crossings = 0
  let length = 0
  pairs.forEach((a, i) => {
    length += Math.abs(a.left.y - a.right.y)
    for (const b of pairs.slice(i + 1)) {
      if (a.left.rank === b.left.rank && (a.left.y - b.left.y) * (a.right.y - b.right.y) < 0) crossings++
    }
  })
  return { crossings, length }
}

// Links that skip a column reserve an empty lane there, so they never run behind an unrelated card.
export function arrange(cards: Slot[], links: Span[], gap: number) {
  const byKey = new Map(cards.map((card) => [card.key, card]))
  const columns = new Map<number, Slot[]>()
  const place = (slot: Slot) => {
    if (!columns.has(slot.rank)) columns.set(slot.rank, [])
    columns.get(slot.rank)!.push(slot)
  }
  cards.forEach(place)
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
  for (const rank of ranks) settle(columns.get(rank)!, gap, () => 0)

  let best = { ...quality(pairs), y: slots.map((slot) => slot.y) }
  for (let pass = 0; pass < 12; pass++) {
    const forward = pass % 2 === 0
    for (const rank of forward ? ranks : ranks.toReversed()) {
      settle(columns.get(rank)!, gap, (slot) => {
        const near = forward ? before.get(slot) : after.get(slot)
        const linked = pass < 8 ? near : [...(before.get(slot) ?? []), ...(after.get(slot) ?? [])]
        return linked?.length ? linked.reduce((sum, { y }) => sum + y, 0) / linked.length : slot.y
      })
    }
    const score = quality(pairs)
    if (score.crossings < best.crossings || (score.crossings === best.crossings && score.length < best.length))
      best = { ...score, y: slots.map((slot) => slot.y) }
  }
  slots.forEach((slot, i) => (slot.y = best.y[i]))
  return lanes
}
