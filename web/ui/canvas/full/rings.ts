import { useMemo } from 'react'
import { nameOf } from '../../../../desktop/bridge/project/schema.mjs'
import type { Answer } from '../../../domain/model'
import type { MapState } from '../../../domain/useMap'
import type { Box } from '../routing/paths'
import type { Plan, Tile, Zone } from './pack'

// Parts of the map that stand out at any size: what is new, and where somebody works.
export type Ring = { color: string; items: { box: Box; tag?: string }[] }

// Where some symbols are on the map. Areas follow named groups and merge levels, so a folder may have no area of its
// own. It is then shown by the largest areas that hold nothing but its contents.
export function placesOf({ tiles, zones }: Plan, graph: Answer, ids: ReadonlySet<string>) {
  const places = new Map<string, (Tile | Zone)[]>()
  if (!ids.size) return places
  const parents = new Map([...graph.areas, ...graph.nodes].map((n) => [n.id, n.parent]))
  const inside = new Map<string, Set<Tile>>()
  const all = new Map<Zone, Tile[]>(zones.map((zone) => [zone, []]))
  for (const tile of tiles) {
    for (let zone: Zone | undefined = tile.zone; zone; zone = zone.parent) all.get(zone)?.push(tile)
    // What did not fit into a part belongs to it as well.
    for (let id = tile.more ? tile.node.parent : tile.node.id; id; id = parents.get(id)) {
      if (!ids.has(id)) continue
      if (!inside.has(id)) inside.set(id, new Set())
      inside.get(id)!.add(tile)
    }
  }
  for (const [id, own] of inside) {
    const whole = new Set(zones.filter((zone) => zone.depth && all.get(zone)!.every((tile) => own.has(tile))))
    const covered = (item: Tile | Zone) => {
      const around = 'node' in item ? item.zone : item.parent
      return !!around && whole.has(around)
    }
    places.set(
      id,
      [...whole, ...own].filter((item) => !covered(item))
    )
  }
  return places
}

// What the last version of the file added, the work in progress and the open issues.
export function useRings({ graph, fresh, work }: MapState, plan: Plan): Ring[] {
  const { open, project } = work
  return useMemo(() => {
    const owners = new Map<string, Set<string>>()
    for (const task of open.tasks)
      for (const id of task.nodes ?? []) {
        if (!owners.has(id)) owners.set(id, new Set())
        const agent = project?.get('agents', task.agent)
        if (agent && task.status === 'doing') owners.get(id)!.add(nameOf(agent))
      }
    const issues = new Set(open.issues.flatMap((issue) => issue.nodes ?? []))
    const places = placesOf(plan, graph, new Set([...owners.keys(), ...issues]))
    return [
      {
        color: 'var(--text)',
        items: plan.tiles.filter((tile) => fresh.has(tile.node.id)).map((box) => ({ box })),
      },
      {
        color: 'var(--route-blue)',
        items: [...owners].flatMap(([id, names]) =>
          (places.get(id) ?? []).map((box, i) => ({ box, tag: i ? undefined : [...names].join(', ') }))
        ),
      },
      {
        color: 'var(--route-rose)',
        items: [...issues].flatMap((id) => (places.get(id) ?? []).map((box) => ({ box }))),
      },
    ]
  }, [graph, fresh, open, project, plan])
}

export function drawRings(
  ctx: CanvasRenderingContext2D,
  rings: Ring[],
  zoom: number,
  visible: (box: Box) => boolean,
  ink: (color: string) => string
) {
  const tags: { x: number; y: number; width: number; text: string; color: string }[] = []
  ctx.font = `650 ${11 / zoom}px 'Inter Variable', sans-serif`
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'left'
  ctx.lineWidth = 2.2 / zoom
  const height = 17 / zoom
  for (const [place, { color, items }] of rings.entries()) {
    ctx.strokeStyle = ink(color)
    for (const { box, tag } of items) {
      if (!visible(box)) continue
      const gap = (2.5 + 3 * place) / zoom
      const { x, y, width } = { x: box.x - gap, y: box.y - gap, width: box.width + 2 * gap }
      ctx.beginPath()
      ctx.roundRect(x, y, width, box.height + 2 * gap, Math.min(9 + gap, width / 2, box.height / 2 + gap))
      ctx.stroke()
      if (!tag) continue
      const wide = ctx.measureText(tag).width + 14 / zoom
      // A tag that would hide another one is left out. The ring is still there.
      const at = { x: x + width - Math.min(wide, width), y: y - height * 0.6, width: wide, text: tag, color }
      const hides = tags.some((o) => at.x < o.x + o.width && o.x < at.x + wide && Math.abs(at.y - o.y) < height)
      if (!hides) tags.push(at)
    }
  }
  // Tags are drawn last, so that no ring crosses them.
  for (const { x, y, width, text, color } of tags) {
    ctx.fillStyle = ink(color)
    ctx.beginPath()
    ctx.roundRect(x, y, width, height, height / 2)
    ctx.fill()
    ctx.fillStyle = ink('var(--panel)')
    ctx.fillText(text, x + 7 / zoom, y + height / 2)
  }
}
