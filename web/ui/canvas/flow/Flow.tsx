import type { Edge } from '@xyflow/react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { Scene } from '../layout'
import { draw, trails } from './beads'
import { useLoop } from './loop'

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
  const lines = useMemo(() => trails(scene), [scene])
  const moved = useRef(0)
  const canvas = useLoop(({ ctx, view, step, colorOf }) => {
    moved.current += (step * speed) / Math.sqrt(view.zoom)
    const looks = edges.map((edge) => ({
      color: colorOf('var(--route-' + edge.data!.tone + ')'),
      muted: edge.className === 'route-muted',
    }))
    draw(ctx, lines, looks, moved.current, view.zoom)
  })
  return <canvas ref={canvas} className="flow" aria-hidden />
}
