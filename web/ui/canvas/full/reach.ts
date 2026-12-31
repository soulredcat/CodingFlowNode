import type { Viewport } from '@xyflow/react'
import type { Box } from '../routing/paths'
import { readable } from './draw'
import type { Plan, Tile, Zone } from './pack'

// What the arrow keys can reach: every symbol once its name is readable, and the files around them before that.
export function reachable({ tiles }: Plan, zoom: number): (Tile | Zone)[] {
  if (readable(zoom)) return tiles
  const outside = (tile: Tile) => {
    for (let zone: Zone | undefined = tile.zone; zone; zone = zone.parent)
      if (zone.cover && zone.depth) return zone
    return tile
  }
  return [...new Set(tiles.map(outside))]
}

// From a zone whose contents are in reach the way first leads inside, to the box at its top left.
export function entrance(from: Tile | Zone, items: (Tile | Zone)[]) {
  const within = (item: Tile | Zone) => {
    const around = 'zone' in item ? item.zone : item.parent
    for (let zone: Zone | undefined = around; zone; zone = zone.parent) if (zone === from) return true
    return false
  }
  return items.filter(within).sort((a, b) => a.y - b.y || a.x - b.x)[0]
}

export function nearest<T extends Box>(boxes: T[], { x, y, zoom }: Viewport, element: HTMLElement) {
  const center = { x: (element.clientWidth / 2 - x) / zoom, y: (element.clientHeight / 2 - y) / zoom }
  const away = (box: Box) => Math.hypot(box.x + box.width / 2 - center.x, box.y + box.height / 2 - center.y)
  return boxes.reduce<T | undefined>((best, box) => (best && away(best) <= away(box) ? best : box), undefined)
}
