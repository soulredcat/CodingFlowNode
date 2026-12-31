import { useViewport, type Viewport } from '@xyflow/react'
import { useEffect, useRef } from 'react'

export type Frame = {
  ctx: CanvasRenderingContext2D
  view: Viewport
  step: number
  colorOf: (color: string) => string
}

// Colors come from the style sheet. A canvas needs their resolved values, which stay valid until the theme changes.
export function palette(element: HTMLCanvasElement) {
  const app = element.closest('.app')!
  let theme = app.className
  let known = new Map<string, string>()
  return (color: string) => {
    if (theme !== app.className) {
      theme = app.className
      known = new Map()
    }
    if (!known.has(color)) {
      element.style.color = color
      known.set(color, getComputedStyle(element).color)
    }
    return known.get(color)!
  }
}

export function fitPixels(element: HTMLCanvasElement) {
  const scale = Math.min(2, window.devicePixelRatio)
  element.width = Math.round(element.clientWidth * scale)
  element.height = Math.round(element.clientHeight * scale)
}

// Clear the canvas and let one unit of the drawing match one unit of the map.
export function enter(ctx: CanvasRenderingContext2D, { x, y, zoom }: Viewport) {
  const { canvas } = ctx
  const scale = canvas.width / canvas.clientWidth || 1
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.clearRect(0, 0, canvas.width, canvas.height)
  ctx.setTransform(zoom * scale, 0, 0, zoom * scale, x * scale, y * scale)
}

// Redraw one canvas for as long as it is on screen. The step is the time since the last frame in seconds.
export function useLoop(draw: (frame: Frame) => void) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const view = useViewport()
  const latest = useRef({ draw, view })
  latest.current = { draw, view }
  useEffect(() => {
    const element = canvas.current!
    const ctx = element.getContext('2d')!
    const colorOf = palette(element)
    let [frame, last] = [0, performance.now()]
    const resize = new ResizeObserver(() => fitPixels(element))
    resize.observe(element)
    const tick = (now: number) => {
      frame = requestAnimationFrame(tick)
      // Draw at most 60 frames per second, and half of that while another window has the focus.
      if (now - last < (document.hasFocus() ? 14 : 30)) return
      const step = Math.min(now - last, 100) / 1000
      last = now
      const { draw, view } = latest.current
      enter(ctx, view)
      draw({ ctx, view, step, colorOf })
    }
    frame = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(frame)
      resize.disconnect()
    }
  }, [])
  return canvas
}
