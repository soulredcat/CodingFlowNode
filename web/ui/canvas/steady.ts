import { getNodesBounds, getViewportForBounds, useReactFlow, type Node } from '@xyflow/react'
import { useLayoutEffect, useRef, type RefObject } from 'react'
import type { Box } from './routing/paths'
import type { Fit } from './Zoom'

type Limits = Required<Pick<Fit, 'padding' | 'minZoom' | 'maxZoom'>>
type Shown = { version: object; nodes: Node[]; places: Map<string, Box> }

// Keep the view when a new version of the file replaces the map. A map that filled the window fills it again.
// Otherwise the selected box, or else the one in the middle, stays in its place on screen.
export function useSteady(
  shown: Shown,
  selected: string,
  { padding, minZoom, maxZoom }: Limits,
  stage: RefObject<HTMLElement | null>
) {
  const { getViewport, setViewport } = useReactFlow()
  const last = useRef(shown)
  useLayoutEffect(() => {
    const before = last.current
    last.current = shown
    if (before.version === shown.version) return
    const { clientWidth: width, clientHeight: height } = stage.current!
    const whole = ({ nodes }: Shown) =>
      getViewportForBounds(getNodesBounds(nodes), width, height, minZoom, maxZoom, padding)
    const [now, filled] = [getViewport(), whole(before)]
    const moved = Math.max(Math.abs(now.x - filled.x), Math.abs(now.y - filled.y)) > 2
    const { zoom } = now
    const middle = { x: (width / 2 - now.x) / zoom, y: (height / 2 - now.y) / zoom }
    const away = ({ x, y, width, height }: Box) => Math.hypot(x + width / 2 - middle.x, y + height / 2 - middle.y)
    let kept = before.places.has(selected) && shown.places.has(selected) ? selected : ''
    let least = Infinity
    if (!kept)
      for (const [id, box] of before.places)
        // The whole map has no name.
        if (id && away(box) < least && shown.places.has(id)) [kept, least] = [id, away(box)]
    if (!kept || (!moved && Math.abs(zoom - filled.zoom) < 0.005)) return void setViewport(whole(shown))
    const [from, to] = [before.places.get(kept)!, shown.places.get(kept)!]
    void setViewport({ x: now.x - (to.x - from.x) * zoom, y: now.y - (to.y - from.y) * zoom, zoom })
  })
}
