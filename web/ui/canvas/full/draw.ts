import type { Viewport } from '@xyflow/react'
import type { Tint } from '../../../domain/routes'
import type { Box } from '../routing/paths'
import { pointOn, type Wire, type Wires } from './links'
import type { Plan, Tile, Zone } from './pack'

type Ink = (color: string) => string
export type Tints = { levels: Map<string, Tint>; symbols: Map<string, Tint> }
export type Picture = { plan: Plan; wires: Wires; tints: Tints }
// What the pointer or the selection brings out. Everything else steps back.
export type Focus = { ids: Set<string>; near: Set<string>; wires: { wire: Wire; color: string }[] }

export const colorOf = (tint?: Tint) =>
  tint?.shift
    ? `oklch(from var(--route-${tint.tone}) l c calc(h + ${tint.shift}))`
    : `var(--route-${tint?.tone ?? 'slate'})`
const sans = "'Inter Variable', sans-serif"
const mono = "'JetBrains Mono Variable', monospace"
// The smallest text worth drawing, in pixels on screen.
const legible = 6.5
const nameSize = 13
export const readable = (zoom: number) => nameSize * zoom >= legible

const clip = (text: string, room: number, letter: number) => {
  const count = Math.floor(room / letter)
  return text.length <= count ? text : count < 3 ? '' : text.slice(0, count - 1) + '…'
}

const overlap = (a: Box, b: Box) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

function line(ctx: CanvasRenderingContext2D, { curve }: Wire) {
  ctx.moveTo(curve.x1, curve.y1)
  ctx.quadraticCurveTo(curve.cx, curve.cy, curve.x2, curve.y2)
}

function arrow(ctx: CanvasRenderingContext2D, { curve: { cx, cy, x2, y2 } }: Wire, size: number) {
  const angle = Math.atan2(y2 - cy, x2 - cx)
  ctx.beginPath()
  ctx.moveTo(x2, y2)
  for (const side of [-0.42, 0.42])
    ctx.lineTo(x2 - Math.cos(angle + side) * size, y2 - Math.sin(angle + side) * size)
  ctx.fill()
}

// Show the most detailed links that still leave the map readable. Zooming in spreads them over more room, so
// combined links open up level by level until every symbol has its own.
export function pickWires({ plan, wires }: Picture, zoom: number, size: { width: number; height: number }) {
  const whole = Math.min(size.width / plan.width, size.height / plan.height)
  const room = 240 * Math.max(1, zoom / whole) ** 2
  if (!wires.levels.length || (readable(zoom) && wires.symbols.length <= room)) return wires.symbols
  return wires.levels.findLast((level) => level.length <= room) ?? wires.levels[0].slice(0, room)
}

const thickness = (count: number) => Math.min(5, 1 + Math.log2(count) * 0.55)

export function drawMap(
  ctx: CanvasRenderingContext2D,
  { plan, wires, tints }: Picture,
  { x, y, zoom }: Viewport,
  size: { width: number; height: number },
  ink: Ink,
  focus?: Focus,
  fresh?: ReadonlySet<string>
) {
  const [text, muted, panel, bg] = ['--text', '--sub', '--panel', '--bg'].map((name) => ink(`var(${name})`))
  const screen = { x: -x / zoom, y: -y / zoom, width: size.width / zoom, height: size.height / zoom }
  const visible = (box: Box) => overlap(box, screen)
  const close = readable(zoom)
  const box = ({ x, y, width, height }: Box, radius: number) => {
    ctx.beginPath()
    ctx.roundRect(x, y, width, height, Math.min(radius, width / 2, height / 2))
  }
  const zones = plan.zones.filter((zone) => zone.depth && visible(zone))
  for (const zone of zones) {
    const color = ink(colorOf(tints.levels.get(zone.id)))
    box(zone, Math.min(34, Math.max(9, zone.bar * 0.25)))
    ctx.fillStyle = ctx.strokeStyle = color
    ctx.globalAlpha = 0.13 / (1 + 0.6 * (zone.depth - 1))
    ctx.fill()
    ctx.globalAlpha = zone.type === 'group' ? 0.75 : 0.42
    ctx.lineWidth = (zone.type === 'group' ? 1.8 : 1) / zoom
    ctx.stroke()
  }

  const base = pickWires({ plan, wires, tints }, zoom, size)
  ctx.globalAlpha = focus ? 0.07 : close ? 0.34 : 0.45
  for (const wire of base) {
    const { x1, y1, cx, cy, x2, y2 } = wire.curve
    const [left, top] = [Math.min(x1, cx, x2), Math.min(y1, cy, y2)]
    if (!visible({ x: left, y: top, width: Math.max(x1, cx, x2) - left, height: Math.max(y1, cy, y2) - top }))
      continue
    const { source } = wire
    ctx.strokeStyle = ink(
      colorOf('node' in source ? tints.symbols.get(source.node.id) : tints.levels.get(source.id))
    )
    ctx.lineWidth = thickness(wire.count) / zoom
    ctx.beginPath()
    line(ctx, wire)
    ctx.stroke()
  }

  ctx.textBaseline = 'middle'
  ctx.textAlign = 'left'
  ctx.font = `560 ${nameSize}px ${mono}`
  for (const tile of plan.tiles) {
    if (!visible(tile)) continue
    const lit = !focus || focus.near.has(tile.node.id)
    const color = ink(colorOf(tints.symbols.get(tile.node.id)))
    box(tile, 7)
    ctx.globalAlpha = 1
    ctx.fillStyle = panel
    ctx.fill()
    ctx.fillStyle = ctx.strokeStyle = color
    ctx.globalAlpha = (close ? 0.16 : 0.3) * (lit ? 1 : 0.45)
    ctx.fill()
    ctx.globalAlpha = lit ? 0.8 : 0.2
    ctx.lineWidth = (focus && lit ? 1.6 : 0.9) / Math.max(zoom, 0.6)
    ctx.setLineDash(tile.node.planned || tile.more ? [5, 4] : [])
    ctx.stroke()
    ctx.setLineDash([])
    if (!close) continue
    ctx.globalAlpha = lit ? 1 : 0.35
    ctx.fillStyle = tile.more ? muted : text
    ctx.fillText(clip(tile.node.label, tile.width - 16, 7.85), tile.x + 10, tile.y + tile.height / 2 + 0.5)
  }

  // From afar the contents have no names, so the name of a file or folder may cover them.
  const covered = new Set<Zone>()
  if (!close) {
    const taken: Box[] = []
    const files = zones.filter((zone) => zone.cover && zone.bar * 0.5 * zoom < 10)
    for (const zone of files.sort((a, b) => b.width * b.height - a.width * a.height)) {
      const name = zone.title.split(' / ').at(-1)!
      const around = zone.type === 'file' ? { ...zone, y: zone.y + 4, height: zone.height - 8 } : zone.grid!
      const wide = (around.width * 0.96) / (name.length * 0.6 + 1)
      const size = Math.min(wide, around.height * 0.42, 13 / zoom)
      if (size * zoom < legible) continue
      const [width, height] = [(name.length * 0.6 + 0.9) * size, size * 1.56]
      const at = { x: around.x + around.width / 2, y: around.y + around.height / 2 }
      const label = { x: at.x - width / 2, y: at.y - height / 2, width, height }
      if (taken.some((other) => overlap(label, other))) continue
      taken.push(label)
      covered.add(zone)
      box(label, size * 0.4)
      ctx.fillStyle = bg
      ctx.globalAlpha = focus ? 0.4 : 0.78
      ctx.fill()
      ctx.font = `650 ${size}px ${mono}`
      ctx.globalAlpha = focus ? 0.55 : 1
      ctx.fillStyle = text
      ctx.textAlign = 'center'
      ctx.fillText(name, at.x, at.y + size * 0.04)
      ctx.textAlign = 'left'
    }
  }
  // Titles inside a covered zone would run into its name.
  const under = (zone?: Zone): boolean => !!zone && (covered.has(zone) || under(zone.parent))
  for (const zone of zones) if (!under(zone)) titleOf(zone)
  function titleOf(zone: Zone) {
    const size = Math.min(zone.bar * 0.6, 21 / zoom)
    ctx.globalAlpha = focus ? 0.55 : 1
    if (size * zoom < legible) return
    // A title stays in view while its zone reaches beyond the left side of the screen.
    const pad = Math.max(8, size * 0.6)
    const start = Math.max(zone.x, Math.min(screen.x, zone.x + zone.width * 0.7)) + pad
    const room = zone.x + zone.width - start - pad
    const name = clip(zone.title, room, size * 0.58)
    ctx.font = `${zone.type === 'group' ? 700 : 620} ${size}px ${sans}`
    ctx.fillStyle = text
    ctx.fillText(name, start, zone.y + zone.bar / 2)
    const used = ctx.measureText(name + ' ').width
    if (used + size * 3 > room) return
    ctx.font = `500 ${size * 0.8}px ${sans}`
    ctx.fillStyle = muted
    ctx.fillText(zone.total.toLocaleString(), start + used, zone.y + zone.bar / 2)
  }
  if (focus) drawFocus(ctx, plan, wires, zoom, ink, focus, close)
  // What the last version of the file added gets a ring that is visible at any size.
  ctx.globalAlpha = 1
  ctx.strokeStyle = text
  ctx.lineWidth = 2.2 / zoom
  if (fresh?.size)
    for (const tile of plan.tiles) {
      if (!fresh.has(tile.node.id) || !visible(tile)) continue
      const gap = 2.5 / zoom
      box(
        { x: tile.x - gap, y: tile.y - gap, width: tile.width + 2 * gap, height: tile.height + 2 * gap },
        7 + gap
      )
      ctx.stroke()
    }
  ctx.globalAlpha = 1
}

function drawFocus(
  ctx: CanvasRenderingContext2D,
  { tiles, zones }: Plan,
  { anchors }: Wires,
  zoom: number,
  ink: Ink,
  { ids, near, wires }: Focus,
  close: boolean
) {
  ctx.globalAlpha = wires.length > 120 ? 0.55 : 0.95
  for (const { wire, color } of wires) {
    ctx.strokeStyle = ctx.fillStyle = ink(color)
    ctx.lineWidth = (thickness(wire.count) + 0.7) / zoom
    ctx.beginPath()
    line(ctx, wire)
    ctx.stroke()
    arrow(ctx, wire, 9 / zoom)
  }
  ctx.globalAlpha = 1
  const colors = new Map<string, string>()
  for (const { wire, color } of wires)
    for (const id of [wire.from, wire.to]) if (!ids.has(id)) colors.set(id, color)
  const mark = (item: Tile | Zone, color: string) => {
    ctx.strokeStyle = ink(color)
    ctx.lineWidth = 2.4 / zoom
    ctx.beginPath()
    ctx.roundRect(item.x, item.y, item.width, item.height, 'node' in item ? 7 : 12)
    ctx.stroke()
  }
  for (const zone of zones) if (ids.has(zone.id)) mark(zone, 'var(--route-violet)')
  const own = ids.size === 1 ? tiles.filter((tile) => ids.has(tile.node.id)) : []
  const others = tiles.filter(
    (tile) => !ids.has(tile.node.id) && near.has(tile.node.id) && colors.has(tile.node.id)
  )
  for (const tile of own) mark(tile, 'var(--route-violet)')
  for (const tile of others) mark(tile, colors.get(tile.node.id)!)
  if (close) return
  // Name the linked symbols where the map is too small to show names. Names that would collide are left out.
  const size = 12 / zoom
  const taken: Box[] = []
  ctx.font = `620 ${size}px ${mono}`
  ctx.textAlign = 'center'
  for (const tile of [...own, ...others].slice(0, 60)) {
    if (anchors.get(tile.node.id) !== tile) continue
    const name = clip(tile.node.label, 34 * size, size)
    const [width, height] = [name.length * 0.6 * size + size, size * 1.6]
    const at = { x: tile.x + tile.width / 2, y: tile.y + tile.height / 2 }
    const area = { x: at.x - width / 2, y: at.y - height / 2, width, height }
    if (taken.some((other) => overlap(area, other))) continue
    taken.push(area)
    ctx.beginPath()
    ctx.roundRect(area.x, area.y, width, height, size * 0.4)
    ctx.fillStyle = ink('var(--panel)')
    ctx.fill()
    ctx.strokeStyle = ink(colors.get(tile.node.id) ?? 'var(--route-violet)')
    ctx.lineWidth = 1.4 / zoom
    ctx.stroke()
    ctx.fillStyle = ink('var(--text)')
    ctx.fillText(name, at.x, at.y + size * 0.05)
  }
  ctx.textAlign = 'left'
}

export const steady = 220
// Beads run along the visible links, evenly spaced on screen at any zoom.
export function drawBeads(
  ctx: CanvasRenderingContext2D,
  lines: { wire: Wire; color: string }[],
  zoom: number,
  moved: number,
  ink: Ink
) {
  lines.slice(0, steady).forEach(({ wire, color }, i) => {
    const length = wire.curve.length * zoom
    if (length < 14) return
    const spacing = Math.min(wire.count > 4 ? 70 : 120, Math.max(40, length * 0.8))
    const radius = (wire.count > 4 ? 2.6 : 2.1) / zoom
    for (let head = (moved + ((i * 0.618) % 1) * spacing) % spacing; head < length - 8; head += spacing) {
      const { x, y } = pointOn(wire.curve, head / length)
      ctx.beginPath()
      ctx.arc(x, y, radius * 2, 0, Math.PI * 2)
      ctx.fillStyle = ink(color)
      ctx.globalAlpha = 0.28
      ctx.fill()
      ctx.beginPath()
      ctx.arc(x, y, radius, 0, Math.PI * 2)
      ctx.globalAlpha = 1
      ctx.fill()
      ctx.beginPath()
      ctx.arc(x, y, radius * 0.5, 0, Math.PI * 2)
      ctx.fillStyle = 'white'
      ctx.fill()
    }
  })
}
