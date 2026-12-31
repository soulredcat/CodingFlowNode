import { MarkerType, type Edge } from '@xyflow/react'
import { locationOf, proof, type Relation, type Answer } from '../../domain/model'
import { linkTone, type Route, type ColorMode } from '../../domain/routes'

export function layout(
  a: Answer,
  routes: Map<string, Route>,
  mode: ColorMode,
  selected: string,
  highlight: string,
  hovered: string
) {
  const items = a.nodes.slice(0, 40)
  const ids = new Map(items.map((n, i) => [n.id, 's' + i]))
  const ranks = items.map((n) => routes.get(n.id)!.rank)
  const offsets = new Map<number, number>()
  const nodes = items.map((symbol, i) => {
    const route = routes.get(symbol.id)!
    const rank = ranks[i]
    const row = offsets.get(rank) || 0
    offsets.set(rank, row + 1)
    const count = ranks.filter((x) => x === rank).length
    const staircase = items.length <= 4 && new Set(ranks).size === items.length
    return {
      id: ids.get(symbol.id)!,
      type: 'card',
      data: { symbol, route, active: symbol.id === selected, step: a.path.length ? rank + 1 : 0 },
      className: highlight && route.key !== highlight ? 'route-muted' : '',
      position: { x: rank * (staircase ? 311 : 350), y: staircase ? rank * 164 : (row - (count - 1) / 2) * 132 },
      width: 244,
      height: 104,
      ariaLabel: [symbol.label, route.role, locationOf(symbol), symbol.id === selected && 'Selected']
        .filter(Boolean)
        .join(' · '),
    }
  })
  const groups = new Map<string, Relation[]>()
  for (const edge of a.edges) {
    if (!ids.has(edge.from) || !ids.has(edge.to)) continue
    const key = JSON.stringify([edge.from, edge.to, edge.type])
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key)!.push(edge)
  }
  const fanIn = new Map<string, number>()
  const fanOut = new Map<string, number>()
  for (const [edge] of groups.values()) {
    fanIn.set(edge.to, (fanIn.get(edge.to) ?? 0) + 1)
    fanOut.set(edge.from, (fanOut.get(edge.from) ?? 0) + 1)
  }
  const edges: Edge[] = Array.from(groups.values())
    .slice(0, 80)
    .map((group, i) => {
      const e = group[0]
      const from = routes.get(e.from)!
      const to = routes.get(e.to)!
      const tone = linkTone(from, to, mode)
      const stroke = 'var(--route-' + tone + ')'
      const incident = hovered === e.from || hovered === e.to
      const branching = fanIn.get(e.to)! > 1 || fanOut.get(e.from)! > 1
      const muted = hovered ? !incident : highlight && from.key !== highlight && to.key !== highlight
      const certainty = proof(group)
      const label = [
        certainty === 'Inferred' ? '≈' : certainty === 'Unspecified' ? '?' : '',
        e.type === 'calls' ? '' : e.type,
        group.length > 1 ? '×' + group.length : '',
      ]
        .filter(Boolean)
        .join(' ')
      return {
        id: 'e' + i,
        source: ids.get(e.from)!,
        target: ids.get(e.to)!,
        type: branching && from.rank < to.rank ? 'default' : 'smoothstep',
        zIndex: incident ? 2 : 0,
        data: { group },
        className: muted ? 'route-muted' : '',
        label,
        ariaLabel: e.type + ' · ' + certainty,
        labelStyle: { fill: stroke, fontWeight: 700 },
        labelBgStyle: { fill: 'var(--panel)', stroke, strokeWidth: 0.8 },
        labelBgPadding: [6, 4],
        labelBgBorderRadius: 6,
        style: {
          stroke,
          strokeWidth: incident || (highlight && !muted) ? 3.5 : 2.6,
          strokeDasharray: e.type === 'calls' ? undefined : '5 4',
        },
        markerEnd: { type: MarkerType.ArrowClosed, color: stroke, width: 15, height: 15 },
      }
    })
  return { nodes, edges, limited: items.length < a.nodes.length || groups.size > edges.length }
}
