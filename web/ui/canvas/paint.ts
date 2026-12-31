import { MarkerType, type Edge, type Node } from '@xyflow/react'
import { locationOf } from '../../domain/model'
import { titleOf } from '../../domain/groups'
import { linkTone, type Route, type ColorMode, type Tint } from '../../domain/routes'
import type { Scene, SceneCard } from './layout'

type Look = {
  mode: ColorMode
  selected: string
  highlight: string
  hovered: string
  tints: Map<string, Tint>
  toggle: (id: string) => void
}

const common = <T>(values: T[], mixed: T) => (values.every((value) => value === values[0]) ? values[0] : mixed)
export const nameOf = ({ symbol, folded }: SceneCard) => symbol?.label ?? titleOf(folded!.names, 3)

export function paint(scene: Scene, routes: Map<string, Route>, look: Look) {
  const { mode, selected, highlight, hovered, tints, toggle } = look
  const ids = new Map(scene.cards.map(({ id }, i) => [id, 's' + i]))
  const names = new Map(scene.cards.map((card) => [card.id, nameOf(card)]))
  const lit = new Map(
    scene.cards.map(({ id, symbols }) => [id, symbols.some((n) => routes.get(n.id)!.key === highlight)])
  )
  const areas = scene.areas.map(({ area, depth, x, y, width, height }): Node => ({
    id: 'a:' + area.id,
    type: 'area',
    data: { area, depth, tint: tints.get(area.id), toggle },
    position: { x, y },
    width,
    height,
    zIndex: depth - 1000,
    focusable: false,
    style: { pointerEvents: 'none' },
  }))
  const cards = scene.cards.map((card): Node => {
    const { id, symbol, folded, symbols, x, y } = card
    const own = symbols.map((n) => routes.get(n.id)!)
    const active = symbols.some((n) => n.id === selected)
    const shared = {
      id: ids.get(id)!,
      className: highlight && !lit.get(id) ? 'route-muted' : '',
      position: { x, y },
      width: scene.width,
      height: scene.size,
    }
    if (folded) {
      return {
        ...shared,
        type: 'folded',
        data: { card: id, folded, tint: tints.get(folded.id), active, compact: scene.compact, toggle },
        ariaLabel: titleOf(folded.names) + ' · ' + symbols.length + ' symbols',
      }
    }
    return {
      ...shared,
      type: 'card',
      data: {
        card: id,
        symbol,
        route: own[0],
        active,
        compact: scene.compact,
        step: scene.steps ? own[0].rank + 1 : 0,
      },
      ariaLabel: [symbol!.label, own[0].role, locationOf(symbol!), active && 'Selected']
        .filter(Boolean)
        .join(' · '),
    }
  })
  const edges = scene.links.map(({ from, to, type, relations, certainty, label, drawing }, i): Edge => {
    const tone = common(
      relations.map((e) => linkTone(routes.get(e.from)!, routes.get(e.to)!, mode)),
      'slate'
    )
    const stroke = 'var(--route-' + tone + ')'
    const incident = hovered === from || hovered === to
    const muted = hovered ? !incident : highlight && !lit.get(from) && !lit.get(to)
    const title = names.get(from) + ' → ' + names.get(to)
    return {
      id: 'e' + i,
      source: ids.get(from)!,
      target: ids.get(to)!,
      type: 'link',
      zIndex: incident ? 2 : 0,
      data: { relations, drawing, title, tone },
      className: muted ? 'route-muted' : '',
      label,
      ariaLabel: title + ' · ' + type + ' · ' + certainty,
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
  return { nodes: [...areas, ...cards], edges }
}
