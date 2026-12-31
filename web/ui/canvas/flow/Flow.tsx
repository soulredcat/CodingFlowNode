import { useViewport, type Edge } from '@xyflow/react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { Scene } from '../layout'
import { draw, trails } from './beads'

const speed = 70
const quiet = window.matchMedia('(prefers-reduced-motion: reduce)')

export function useFlow() {
  const [on, setOn] = useState(() => {
    try {
      return localStorage.getItem('flow') !== 'off'
    } catch {
      return true
    }
  })
  const [allowed, setAllowed] = useState(!quiet.matches)
  useEffect(() => {
    const update = () => setAllowed(!quiet.matches)
    quiet.addEventListener('change', update)
    return () => quiet.removeEventListener('change', update)
  }, [])
  const toggle = () => {
    setOn(!on)
    try {
      localStorage.setItem('flow', on ? 'off' : 'on')
    } catch {
      /* Preferences are optional. */
    }
  }
  return { allowed, on: on && allowed, toggle }
}

// Beads move from the caller to the called symbol. They show direction, not live traffic. One canvas above
// the links keeps the map itself still, which costs far less than animating every link.
export function Flow({ scene, edges }: { scene: Scene; edges: Edge[] }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const lines = useMemo(() => trails(scene), [scene])
  const view = useViewport()
  const latest = useRef({ lines, edges, view })
  latest.current = { lines, edges, view }
  useEffect(() => {
    const element = canvas.current!
    const ctx = element.getContext('2d')!
    const app = element.closest('.app')!
    let [frame, last, moved, theme] = [0, performance.now(), 0, '']
    let colors = new Map<string, string>()
    const resize = new ResizeObserver(() => {
      const scale = Math.min(2, window.devicePixelRatio)
      element.width = Math.round(element.clientWidth * scale)
      element.height = Math.round(element.clientHeight * scale)
    })
    resize.observe(element)
    const colorOf = (tone: string) => {
      if (!colors.has(tone)) colors.set(tone, getComputedStyle(element).getPropertyValue('--route-' + tone))
      return colors.get(tone)!
    }
    const tick = (now: number) => {
      frame = requestAnimationFrame(tick)
      // Draw at most 60 frames per second, and half of that while another window has the focus.
      if (now - last < (document.hasFocus() ? 14 : 30)) return
      const { lines, edges, view } = latest.current
      moved += ((Math.min(now - last, 100) / 1000) * speed) / Math.sqrt(view.zoom)
      last = now
      if (theme !== app.className) {
        theme = app.className
        colors = new Map()
      }
      const scale = element.width / element.clientWidth || 1
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.clearRect(0, 0, element.width, element.height)
      ctx.setTransform(view.zoom * scale, 0, 0, view.zoom * scale, view.x * scale, view.y * scale)
      const looks = edges.map((edge) => ({
        color: colorOf(String(edge.data!.tone)),
        muted: edge.className === 'route-muted',
      }))
      draw(ctx, lines, looks, moved, view.zoom)
    }
    frame = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(frame)
      resize.disconnect()
    }
  }, [])
  return <canvas ref={canvas} className="flow" aria-hidden />
}
