import type { Slot } from './layers'

// A region encloses slots and further regions. Two regions that share a column never share a row.
export type Region = {
  key: string
  slots: Slot[]
  regions: Region[]
  first: number
  last: number
  top: number
  bottom: number
  left: number
  right: number
}
type Item = { first: number; last: number; top: number; height: number; lane: boolean; move: (by: number) => void }

export const titleHeight = 32
export const padding = 14

export const region = (key: string, slots: Slot[] = [], regions: Region[] = []): Region => ({
  key,
  slots,
  regions,
  first: 0,
  last: 0,
  top: 0,
  bottom: 0,
  left: 0,
  right: 0,
})

function shift(target: Region, by: number) {
  target.top += by
  target.bottom += by
  for (const slot of target.slots) slot.y += by
  for (const child of target.regions) shift(child, by)
}

function separate(items: Item[], gap: number) {
  const pack = (list: Item[], start: (item: Item) => number) => {
    const cards = new Map<number, number>()
    const lanes = new Map<number, number>()
    return list.map((item) => {
      let top = start(item)
      for (let rank = item.first; rank <= item.last; rank++) {
        top = Math.max(top, (cards.get(rank) ?? -Infinity) + (item.lane ? 12 : gap))
        top = Math.max(top, (lanes.get(rank) ?? -Infinity) + (item.lane ? 2 : 12))
      }
      for (let rank = item.first; rank <= item.last; rank++)
        (item.lane ? lanes : cards).set(rank, top + item.height)
      return top
    })
  }
  items.sort((a, b) => a.top + a.height / 2 - b.top - b.height / 2)
  const reversed = items.toReversed()
  const flip = (tops: number[]) => tops.reverse().map((top, i) => -top - items[i].height)
  // The tightest packing from either end bounds each item, so a region never grows past what its order needs.
  const highest = pack(items, () => 0)
  const height = Math.max(...items.map((item, i) => highest[i] + item.height))
  const lowest = flip(pack(reversed, () => -height))
  const origin = items.reduce((sum, { top }, i) => sum + top - (highest[i] + lowest[i]) / 2, 0) / items.length
  const goal = new Map(
    items.map((item, i) => [item, Math.min(origin + lowest[i], Math.max(origin + highest[i], item.top))])
  )
  // Pushing down and pushing up both keep every gap, so their average does too and stays centered.
  const down = pack(items, (item) => goal.get(item)!)
  const up = flip(pack(reversed, (item) => -goal.get(item)! - item.height))
  items.forEach((item, i) => item.move((down[i] + up[i]) / 2 - item.top))
}

export function settle(target: Region, gap: number, outer = true) {
  for (const child of target.regions) settle(child, gap, false)
  const items = [
    ...target.slots.map((slot): Item => ({
      first: slot.rank,
      last: slot.rank,
      top: slot.y - slot.size / 2,
      height: slot.size,
      lane: !!slot.lane,
      move: (by) => (slot.y += by),
    })),
    ...target.regions.map((child): Item => ({
      first: child.first,
      last: child.last,
      top: child.top,
      height: child.bottom - child.top,
      lane: false,
      move: (by) => shift(child, by),
    })),
  ]
  if (!items.length) return
  separate(items, gap)
  const tops = [...target.slots.map((s) => s.y - s.size / 2), ...target.regions.map((r) => r.top)]
  const bottoms = [...target.slots.map((s) => s.y + s.size / 2), ...target.regions.map((r) => r.bottom)]
  target.first = Math.min(...items.map((item) => item.first))
  target.last = Math.max(...items.map((item) => item.last))
  target.top = Math.min(...tops) - (outer ? 0 : titleHeight)
  target.bottom = Math.max(...bottoms) + (outer ? 0 : padding)
}

// Nested borders that start or end in the same column need room next to that column.
export function insets(root: Region, count: number) {
  const left = Array<number>(count).fill(0)
  const right = Array<number>(count).fill(0)
  const visit = (target: Region) => {
    target.regions.forEach(visit)
    if (target === root) return
    const starts = target.regions.filter((child) => child.first === target.first)
    const ends = target.regions.filter((child) => child.last === target.last)
    target.left = padding + Math.max(0, ...starts.map((child) => child.left))
    target.right = padding + Math.max(0, ...ends.map((child) => child.right))
    left[target.first] = Math.max(left[target.first], target.left)
    right[target.last] = Math.max(right[target.last], target.right)
  }
  visit(root)
  return { left, right }
}
