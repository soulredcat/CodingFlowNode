import { weigh } from '../../../domain/model'
import { titleHeight } from '../routing/regions'
import { labelWidth, type Box } from '../routing/paths'
import { titleWidth, type Scene } from '../layout'
import { sample } from './sample'

// A link sampled at even steps. Room is the free distance around each point that a bead may fill.
export type Trail = { x: Float32Array; y: Float32Array; room: Float32Array; spacing: number; start: number }
export type Look = { color: string; muted: boolean }

const grain = 4
const arrow = 15
const golden = 0.618

// More recorded relations on a link bring its beads closer together. Short links always carry at least one.
const spacingOf = (count: number, length: number) =>
  Math.min(count > 4 ? 56 : count > 1 ? 90 : 140, Math.max(40, length * 0.7))

function distance(box: Box, x: number, y: number) {
  const across = Math.max(box.x - x, 0, x - box.x - box.width)
  const down = Math.max(box.y - y, 0, y - box.y - box.height)
  return Math.sqrt(across * across + down * down)
}

// Beads shrink in tight places and vanish at cards, titles, arrowheads and labels, so they never cover text.
export function trails(scene: Scene): Trail[] {
  const boxes: Box[] = [
    ...scene.cards.map(({ x, y }) => ({ x, y, width: scene.width, height: scene.size })),
    ...scene.areas.map((area) => ({ x: area.x, y: area.y, width: titleWidth(area), height: titleHeight })),
    ...scene.links
      .filter(({ label }) => label)
      .map(({ label, drawing: { spot } }) => {
        const width = labelWidth(label) + 4
        return { x: spot.x - width / 2, y: spot.y - 14, width, height: 28 }
      }),
  ]
  let travelled = 0
  return scene.links.map(({ drawing, relations }, i) => {
    const { x, y, length } = sample(drawing.path, grain)
    const room = x.map((_, at) => {
      let free = length - arrow - at * grain
      for (const box of boxes) {
        if (free <= 0) return 0
        free = Math.min(free, distance(box, x[at], y[at]))
      }
      return Math.max(0, free)
    })
    // On a traced path a bead that arrives at a card continues on the next link.
    const spacing = scene.steps ? 60 : spacingOf(weigh(relations), length)
    const start = scene.steps ? spacing - (travelled % spacing) : ((i * golden) % 1) * spacing
    travelled += length
    return { x, y, room, spacing, start }
  })
}

export function draw(ctx: CanvasRenderingContext2D, all: Trail[], looks: Look[], moved: number, zoom: number) {
  const radius = Math.max(4.4, 2.1 / zoom)
  all.forEach(({ x, y, room, spacing, start }, i) => {
    const { color, muted } = looks[i]
    if (muted) return
    const glow = new Path2D()
    const body = new Path2D()
    const core = new Path2D()
    const dot = (path: Path2D, position: number, scale: number) => {
      const at = Math.floor(position / grain)
      if (at < 0 || at > x.length - 2) return
      const part = position / grain - at
      const mix = (values: Float32Array) => values[at] + (values[at + 1] - values[at]) * part
      const r = Math.min(radius, mix(room) / 2) * scale
      if (r < 0.2) return
      path.moveTo(mix(x) + r, mix(y))
      path.arc(mix(x), mix(y), r, 0, Math.PI * 2)
    }
    for (let head = (start + moved) % spacing; head < x.length * grain + 15; head += spacing) {
      dot(glow, head, 2)
      for (const [behind, scale] of [
        [5, 0.8],
        [10, 0.6],
        [15, 0.4],
      ])
        dot(body, head - behind, scale)
      dot(body, head, 1)
      dot(core, head, 0.55)
    }
    ctx.fillStyle = color
    ctx.globalAlpha = 0.25
    ctx.fill(glow)
    ctx.globalAlpha = 1
    ctx.fill(body)
    ctx.fillStyle = 'white'
    ctx.fill(core)
  })
}
