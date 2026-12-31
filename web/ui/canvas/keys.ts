import { useReactFlow, type Viewport } from '@xyflow/react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type FocusEvent, type KeyboardEvent } from 'react'
import type { MapState } from '../../domain/useMap'
import type { SymbolNode } from '../../domain/model'
import { titleWidth, type Scene } from './layout'
import type { Box } from './routing/paths'
import { titleHeight } from './routing/regions'
import { usual } from './Zoom'

type Step = [number, number]
const steps: Record<string, Step> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
}
const plain = (event: KeyboardEvent) => !event.altKey && !event.ctrlKey && !event.metaKey
export const stepOf = (event: KeyboardEvent) => (plain(event) ? steps[event.key] : undefined)
export const zoomOf = (event: KeyboardEvent) =>
  plain(event) ? { '+': 1.4, '=': 1.4, '-': 1 / 1.4, _: 1 / 1.4, '0': 0 }[event.key] : undefined

// The closest box in one direction. A box in the same row or column wins over a nearer one beside it.
export function neighbor<T extends Box>(from: Box, boxes: T[], [dx, dy]: Step): T | undefined {
  const middle = (box: Box) => [box.x + box.width / 2, box.y + box.height / 2]
  const [x, y] = middle(from)
  let best: T | undefined
  let least = Infinity
  for (const box of boxes) {
    const [a, b] = middle(box)
    const ahead = dx * (a - x) + dy * (b - y)
    if (ahead < 1) continue
    const gap = dx
      ? Math.max(from.y, box.y) - Math.min(from.y + from.height, box.y + box.height)
      : Math.max(from.x, box.x) - Math.min(from.x + from.width, box.x + box.width)
    const aside = Math.abs(dx ? b - y : a - x)
    const cost = ahead + Math.max(0, gap) * (dx ? 0.4 : 3) + aside * 0.05
    if (cost < least) [best, least] = [box, cost]
  }
  return best
}

// Move the map only as far as it takes to see the whole box. The controls at the bottom left stay clear.
export function reveal({ x, y, zoom }: Viewport, box: Box, size: { width: number; height: number }): Viewport {
  const shift = (start: number, length: number, room: number, end: number) =>
    start < 24 ? 24 - start : Math.min(0, Math.max(24 - start, room - end - start - length))
  return {
    x: x + shift(x + box.x * zoom, box.width * zoom, size.width, 24),
    y: y + shift(y + box.y * zoom, box.height * zoom, size.height, 76),
    zoom,
  }
}

type Look = { selected: string; open: (symbol: SymbolNode) => void; hover: (id: string) => void }

// The whole map is one stop of the Tab key. Arrow keys move between its cards and the titles of its areas.
export function useKeys(m: MapState, scene: Scene, { selected, open, hover }: Look) {
  const { getViewport, setViewport, zoomTo, fitView } = useReactFlow()
  const box = useRef<HTMLDivElement>(null)
  const [last, setLast] = useState('')
  const places = useMemo(
    () => [
      ...scene.cards.map(({ id, symbol, x, y }) => ({
        key: id,
        symbol,
        card: true,
        ...{ x, y, width: scene.width, height: scene.size },
      })),
      ...scene.areas.map((region) => ({
        key: region.key,
        symbol: undefined,
        card: false,
        ...{ x: region.x, y: region.y, width: titleWidth(region), height: titleHeight },
      })),
    ],
    [scene]
  )
  const start = scene.cards.find(({ symbols }) => symbols.some((n) => n.id === selected)) ?? scene.cards[0]
  const stop = places.some(({ key }) => key === last) ? last : (start?.id ?? '')
  const go = (key: string) => {
    const element = box.current?.querySelector<HTMLElement>('[data-key="' + CSS.escape(key) + '"]')
    element?.focus({ preventScroll: true })
    return !!element && element === document.activeElement
  }
  // Continue where the keyboard was when a new map replaces the previous one. Its cards appear a moment later.
  useEffect(() => {
    if (!m.keyed.current) return
    m.keyed.current = false
    let frame = 0
    const attempt = (left: number) => {
      if (document.activeElement !== document.body || go(stop) || !left) return
      frame = requestAnimationFrame(() => attempt(left - 1))
    }
    attempt(30)
    return () => cancelAnimationFrame(frame)
  }, [])

  // Another version of the file can put a different card into the same element.
  useLayoutEffect(() => {
    const active = document.activeElement
    if (!box.current?.contains(active) || !places.some(({ key }) => key === last)) return
    if (active?.closest<HTMLElement>('[data-key]')?.dataset.key !== last) go(last)
  }, [m.graph])

  const placeOf = (event: { target: EventTarget }) => {
    const key = (event.target as Element).closest<HTMLElement>('[data-key]')?.dataset.key
    return places.find((place) => place.key === key)
  }
  return {
    stop,
    props: {
      ref: box,
      onFocus: (event: FocusEvent) => {
        const place = placeOf(event)
        if (!place) return
        setLast(place.key)
        if (!event.target.matches(':focus-visible')) return
        hover(place.card ? place.key : '')
        const { clientWidth: width, clientHeight: height } = box.current!
        void setViewport(reveal(getViewport(), place, { width, height }))
      },
      onBlur: () => hover(''),
      onKeyDown: (event: KeyboardEvent) => {
        const place = placeOf(event)
        if (!place) return
        const [step, zoom] = [stepOf(event), zoomOf(event)]
        if (step) {
          // The steps of a route continue in the next row.
          const next =
            scene.rows && place.card && step[0]
              ? places.find(({ card }, i) => card && i === places.indexOf(place) + step[0])
              : neighbor(place, step[0] ? places.filter(({ card }) => card) : places, step)
          if (next) go(next.key)
        } else if (zoom) void zoomTo(getViewport().zoom * zoom)
        else if (zoom === 0) void fitView(usual)
        else if (place.symbol && (event.key === 'Enter' || event.key === ' ')) open(place.symbol)
        else return
        event.preventDefault()
      },
    },
  }
}
