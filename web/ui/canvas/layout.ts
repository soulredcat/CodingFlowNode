import { MarkerType, type Edge } from '@xyflow/react'
import { locationOf, proof, type Relation, type Answer } from '../../domain/model'
import { linkTone, type Route, type ColorMode } from '../../domain/routes'
import { arrange, type Slot } from './routing/layers'
import { draw, labelWidth } from './routing/paths'

const width = 244
type Look = { mode: ColorMode; selected: string; highlight: string; hovered: string }

// Geometry only depends on the loaded graph. Hover and highlight changes reuse it.
export function layout(a: Answer, routes: Map<string, Route>) {
  const items = a.nodes.slice(0, 40)
  const loaded = new Set(items.map((n) => n.id))
  const groups = new Map<string, Relation[]>()
  for (const edge of a.edges) {
    if (!loaded.has(edge.from) || !loaded.has(edge.to)) continue
    const key = JSON.stringify([edge.from, edge.to, edge.type])
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key)!.push(edge)
  }
  const links = Array.from(groups.values())
    .slice(0, 80)
    .map((group) => {
      const { from, to, type } = group[0]
      const certainty = proof(group)
      const mark = certainty === 'Inferred' ? '≈' : certainty === 'Unspecified' ? '?' : ''
      const count = group.length > 1 ? '×' + group.length : ''
      const label = [mark, type === 'calls' ? '' : type, count].filter(Boolean).join(' ')
      return { from, to, type, group, certainty, label }
    })

  const population = new Map<number, number>()
  for (const { id } of items) {
    const { rank } = routes.get(id)!
    population.set(rank, (population.get(rank) ?? 0) + 1)
  }
  const compact = Math.max(0, ...population.values()) > 6
  const stepped = items.length <= 4 && population.size === items.length
  const size = compact ? 64 : 104
  const cards: Slot[] = items.map(({ id }) => {
    const { rank } = routes.get(id)!
    return { key: id, rank, size, y: stepped ? rank * 164 : 0 }
  })
  const lanes = stepped ? links.map(() => []) : arrange(cards, links, compact ? 18 : 28)
  const widest = Math.max(0, ...links.map((link) => labelWidth(link.label)))
  const pitch = width + (stepped ? 67 : Math.max(widest + 48, Math.min(170, 94 + links.length * 2)))
  const drawings = draw(
    cards,
    links,
    lanes,
    links.map((link) => link.label),
    { width, pitch, stepped }
  )
  return {
    items: items.map((symbol, i) => ({
      symbol,
      position: { x: cards[i].rank * pitch, y: cards[i].y - size / 2 },
    })),
    links: links.map((link, i) => ({ ...link, drawing: drawings[i] })),
    compact,
    size,
    steps: a.path.length > 0,
    limited: items.length < a.nodes.length || groups.size > links.length,
  }
}
export type Scene = ReturnType<typeof layout>

export function paint(scene: Scene, routes: Map<string, Route>, { mode, selected, highlight, hovered }: Look) {
  const ids = new Map(scene.items.map(({ symbol }, i) => [symbol.id, 's' + i]))
  const names = new Map(scene.items.map(({ symbol }) => [symbol.id, symbol.label]))
  const nodes = scene.items.map(({ symbol, position }) => {
    const route = routes.get(symbol.id)!
    const active = symbol.id === selected
    return {
      id: ids.get(symbol.id)!,
      type: 'card',
      data: { symbol, route, active, compact: scene.compact, step: scene.steps ? route.rank + 1 : 0 },
      className: highlight && route.key !== highlight ? 'route-muted' : '',
      position,
      width,
      height: scene.size,
      ariaLabel: [symbol.label, route.role, locationOf(symbol), active && 'Selected'].filter(Boolean).join(' · '),
    }
  })
  const edges = scene.links.map(({ from, to, type, group, certainty, label, drawing }, i): Edge => {
    const source = routes.get(from)!
    const target = routes.get(to)!
    const stroke = 'var(--route-' + linkTone(source, target, mode) + ')'
    const incident = hovered === from || hovered === to
    const muted = hovered ? !incident : highlight && source.key !== highlight && target.key !== highlight
    return {
      id: 'e' + i,
      source: ids.get(from)!,
      target: ids.get(to)!,
      type: 'link',
      zIndex: incident ? 2 : 0,
      data: { group, drawing },
      className: muted ? 'route-muted' : '',
      label,
      ariaLabel: names.get(from) + ' → ' + names.get(to) + ' · ' + type + ' · ' + certainty,
      labelStyle: { fill: stroke, fontWeight: 700 },
      labelBgStyle: { fill: 'var(--panel)', stroke, strokeWidth: 0.8 },
      labelBgPadding: [6, 4],
      labelBgBorderRadius: 6,
      style: {
        stroke,
        strokeWidth: incident || (highlight && !muted) ? 3.5 : scene.compact ? 2.2 : 2.6,
        strokeDasharray: type === 'calls' ? undefined : '5 4',
      },
      markerEnd: { type: MarkerType.ArrowClosed, color: stroke, width: 15, height: 15 },
    }
  })
  return { nodes, edges }
}
