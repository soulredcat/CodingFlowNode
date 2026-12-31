import { proof, weigh, type Answer, type Relation, type SymbolNode } from '../../domain/model'
import { columns, layered, type Route } from '../../domain/routes'
import { group, type Area, type Folded, type Grouping } from '../../domain/groups'
import { arrange, type Slot } from './routing/layers'
import { insets, region, settle, titleHeight, type Region } from './routing/regions'
import { draw, labelWidth, type Box } from './routing/paths'
import { chains, wrap } from './routing/rows'

const width = 244
export type SceneCard = {
  id: string
  x: number
  y: number
  rank: number
  symbol?: SymbolNode
  folded?: Folded
  symbols: SymbolNode[]
}
export type SceneArea = Box & { area: Area; depth: number; key: string }

function connect(a: Answer, owner: Map<string, string>, folded: Map<string, Folded>, limit: number) {
  const groups = new Map<string, Relation[]>()
  for (const edge of a.edges) {
    const from = owner.get(edge.from)
    const to = owner.get(edge.to)
    if (!from || !to || (from === to && folded.has(from))) continue
    const key = JSON.stringify([from, to, edge.type])
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key)!.push(edge)
  }
  const links = Array.from(groups.values())
    .slice(0, limit)
    .map((relations) => {
      const [{ type, ...first }] = relations
      const certainty = proof(relations)
      const mark = certainty === 'Inferred' ? '≈' : certainty === 'Unspecified' ? '?' : ''
      const total = weigh(relations)
      const count = total > 1 ? '×' + total : ''
      const label = [mark, type === 'calls' ? '' : type, count].filter(Boolean).join(' ')
      return { from: owner.get(first.from)!, to: owner.get(first.to)!, type, relations, certainty, label }
    })
  return { links, dropped: groups.size > links.length }
}

// Geometry only depends on the loaded graph and its areas. Hover and highlight changes reuse it.
export function layout(a: Answer, routes: Map<string, Route>, grouping: Grouping, closed: ReadonlySet<string>) {
  // A route has one link after another, so many more of its steps fit.
  const [cardLimit, linkLimit] = a.path.length ? [201, 400] : [40, 80]
  const groups = group(a, grouping, closed, cardLimit)
  const { links, dropped } = connect(a, groups.owner, groups.folded, linkLimit)
  const symbols = new Map(a.nodes.map((n) => [n.id, n]))
  // Folding changes who calls whom on screen, so columns follow the visible links from the focus card.
  const visible =
    !groups.folded.size || a.path.length
      ? new Map<string, number>()
      : a.overview
        ? layered(groups.cards, links)
        : columns(groups.cards, links, groups.cards[0])
  const content = groups.cards.map((id) => {
    const folded = groups.folded.get(id)
    const members = folded ? folded.symbols : [symbols.get(id)!]
    const ranks = members.map((n) => routes.get(n.id)!.rank)
    const nearest = ranks.reduce((best, next) => (Math.abs(next) < Math.abs(best) ? next : best))
    return {
      id,
      rank: visible.get(id) ?? nearest,
      folded,
      symbol: folded ? undefined : members[0],
      symbols: members,
    }
  })
  const shared = {
    width,
    root: groups.root,
    steps: a.path.length > 0,
    limited: groups.hidden > 0 || dropped,
  }
  const order = new Map(groups.cards.map((id, i) => [id, i]))
  const route = links.map(({ from, to, label }) => ({ from: order.get(from)!, to: order.get(to)!, label }))
  if (a.path.length && content.length > 4 && route.every(({ from, to }) => to === from + 1)) {
    const compact = content.length > 12
    const size = compact ? 64 : 104
    const around = chains(groups.root)
    const { places, areas, drawings } = wrap(
      groups.cards.map((id) => around.get(id)!),
      route,
      width,
      size
    )
    return {
      ...shared,
      cards: content.map((card, i): SceneCard => ({ ...card, ...places[i] })),
      links: links.map((link, i) => ({ ...link, drawing: drawings[i] })),
      areas: areas as SceneArea[],
      compact,
      size,
      rows: true,
    }
  }
  const ranks = [...new Set(content.map(({ rank }) => rank))].sort((x, y) => x - y)
  const column = new Map(ranks.map((rank, i) => [rank, i]))
  const population = ranks.map((rank) => content.filter((card) => card.rank === rank).length)
  const compact = Math.max(0, ...population) > 6
  const size = compact ? 64 : 104

  const cards = content.map(({ id, rank }): Slot => ({ key: id, rank: column.get(rank)!, size, y: 0 }))
  const slots = new Map(cards.map((card) => [card.key, card]))
  const regionOf = ({ id, cards: inside, areas }: Area): Region =>
    region(
      id,
      inside.map((card) => slots.get(card)!),
      areas.map(regionOf)
    )
  const root = regionOf(groups.root)
  const steps = links.map(({ from, to }) => Math.abs(slots.get(from)!.rank - slots.get(to)!.rank))
  const stepped =
    cards.length <= 4 && ranks.length === cards.length && (!root.regions.length || steps.every((n) => n < 2))
  const gap = compact ? 18 : 28
  if (stepped) {
    // Stairs keep links that skip a card clear of it. Areas line up instead, because their links never skip one.
    for (const card of cards) card.y = root.regions.length ? 0 : card.rank * 164
    if (root.regions.length) settle(root, gap)
  }
  const lanes = stepped ? links.map(() => []) : arrange(root, cards, links, gap)

  const widest = Math.max(0, ...links.map((link) => labelWidth(link.label)))
  const gutter = stepped ? 67 : Math.max(widest + 48, Math.min(170, 94 + links.length * 2))
  const { left, right } = insets(root, ranks.length)
  const x = ranks.map(() => 0)
  for (let i = 1; i < x.length; i++) x[i] = x[i - 1] + width + right[i - 1] + gutter + left[i]

  const areas: SceneArea[] = []
  const collect = (area: Area, box: Region, depth: number) => {
    if (depth) {
      const start = x[box.first] - box.left
      const end = x[box.last] + width + box.right
      const key = 'a:' + area.id
      areas.push({ area, depth, key, x: start, y: box.top, width: end - start, height: box.bottom - box.top })
    }
    area.areas.forEach((child, i) => collect(child, box.regions[i], depth + 1))
  }
  collect(groups.root, root, 0)
  const drawings = draw(
    cards,
    links,
    lanes,
    links.map((link) => link.label),
    areas.map((area) => ({ ...area, width: titleWidth(area), height: titleHeight })),
    { width, x, left, right, stepped }
  )
  return {
    ...shared,
    cards: content.map((card, i): SceneCard => ({ ...card, x: x[cards[i].rank], y: cards[i].y - size / 2 })),
    links: links.map((link, i) => ({ ...link, drawing: drawings[i] })),
    areas,
    compact,
    size,
    rows: false,
  }
}
export type Scene = ReturnType<typeof layout>

// Titles end with the first column, which keeps them out of the space where links turn.
export const titleWidth = (area: Box) => Math.min(area.width, width + 14)
