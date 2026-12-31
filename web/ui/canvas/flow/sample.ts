import type { Point } from '../routing/paths'

const curveSteps = 48

// Corners of a polyline that follows the commands used by the link router: M, L, H, V, Q and C.
function flatten(path: string) {
  const points: Point[] = []
  let here: Point = { x: 0, y: 0 }
  for (const [, command, values] of path.matchAll(/([A-Z])([^A-Z]*)/g)) {
    const n = values.trim().split(' ').map(Number)
    const from = here
    here = { x: command === 'V' ? from.x : n.at(-2)!, y: command === 'H' ? from.y : n.at(-1)! }
    if (command === 'H') here.x = n[0]
    if (command === 'C' || command === 'Q') {
      const first = { x: n[0], y: n[1] }
      // A quadratic curve is a cubic one with both handles two thirds of the way to its control point.
      const lean = (end: Point): Point => ({
        x: end.x + ((first.x - end.x) * 2) / 3,
        y: end.y + ((first.y - end.y) * 2) / 3,
      })
      const [a, b] = command === 'C' ? [first, { x: n[2], y: n[3] }] : [lean(from), lean(here)]
      for (let step = 1; step < curveSteps; step++) {
        const t = step / curveSteps
        const [p, q, r, s] = [(1 - t) ** 3, 3 * (1 - t) ** 2 * t, 3 * (1 - t) * t ** 2, t ** 3]
        points.push({
          x: p * from.x + q * a.x + r * b.x + s * here.x,
          y: p * from.y + q * a.y + r * b.y + s * here.y,
        })
      }
    }
    points.push(here)
  }
  return points
}

// Points at even distances along a path. The browser can do this too, but it starts over for every
// point, which takes about a second on a dense map.
export function sample(path: string, grain: number) {
  const corners = flatten(path)
  const spans = corners.slice(1).map((to, i) => Math.hypot(to.x - corners[i].x, to.y - corners[i].y))
  const length = spans.reduce((sum, span) => sum + span, 0)
  const count = Math.max(2, Math.ceil(length / grain) + 1)
  const [x, y] = [new Float32Array(count), new Float32Array(count)]
  let [span, walked] = [0, 0]
  for (let at = 0; at < count; at++) {
    const target = Math.min(at * grain, length)
    while (span < spans.length - 1 && walked + spans[span] < target) walked += spans[span++]
    const part = Math.min(1, (target - walked) / (spans[span] || 1))
    x[at] = corners[span].x + (corners[span + 1].x - corners[span].x) * part
    y[at] = corners[span].y + (corners[span + 1].y - corners[span].y) * part
  }
  return { x, y, length }
}
