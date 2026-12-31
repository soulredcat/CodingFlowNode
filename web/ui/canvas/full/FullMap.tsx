import { ReactFlow, ReactFlowProvider, useReactFlow, useViewport, type Node } from '@xyflow/react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { Group } from 'lucide-react'
import { plural } from '../../../domain/model'
import type { Grouping } from '../../../domain/groups'
import type { MapState } from '../../../domain/useMap'
import { useFlow } from '../flow/Flow'
import { enter, fitPixels, palette, useLoop } from '../flow/loop'
import { neighbor, reveal, stepOf, zoomOf } from '../keys'
import { describeMark } from '../nodes/WorkMark'
import { useSteady } from '../steady'
import { Zoom } from '../Zoom'
import { colorOf, drawBeads, drawMap, pickWires, type Focus, type Picture } from './draw'
import { hit, isZone, members, wire } from './links'
import { plan, type Tile, type Zone } from './pack'
import { entrance, nearest, reachable } from './reach'
import { useRings } from './rings'

// The controls at the bottom left stay clear of the map.
const fit = { padding: { x: '3%', top: '2%', bottom: '82px' }, minZoom: 0.02, maxZoom: 1.2 } as const
const types = { space: () => null }
// The item under the mouse with its position, or the one chosen with the keyboard.
type Pointer = { item: Tile | Zone; x: number; y: number; keys?: boolean }
const idOf = (item: Tile | Zone) => (isZone(item) ? item.id : item.node.id)
const sizeOf = ({ clientWidth: width, clientHeight: height }: HTMLElement) => ({ width, height })

// Everything the pointer or the selection brings out: its own links and the symbols at their other ends.
function useFocus(m: MapState, picture: Picture, active: string) {
  return useMemo((): Focus | undefined => {
    if (!active) return
    const ids = members(m.graph, active)
    const wires = picture.wires.symbols.flatMap((wire) => {
      const [leaves, enters] = [ids.has(wire.from), ids.has(wire.to)]
      if (!leaves && !enters) return []
      return [{ wire, color: `var(--route-${leaves && enters ? 'violet' : leaves ? 'mint' : 'blue'})` }]
    })
    return { ids, wires, near: new Set([...ids, ...wires.flatMap(({ wire }) => [wire.from, wire.to])]) }
  }, [m.graph, picture, active])
}

function Stage({
  m,
  picture,
  chosen,
  choose,
}: {
  m: MapState
  picture: Picture
  chosen: string
  choose: (id: string) => void
}) {
  const { view } = m
  const { plan: area, wires, tints } = picture
  const { fitView, fitBounds, setCenter, setViewport, screenToFlowPosition, getZoom } = useReactFlow()
  const viewport = useViewport()
  const flow = useFlow()
  const still = !flow.allowed
  const [pointer, setPointer] = useState<Pointer | null>(null)
  const [redraw, setRedraw] = useState(0)
  const canvas = useRef<HTMLCanvasElement>(null)
  const ink = useRef<((color: string) => string) | null>(null)
  const pressed = useRef(view.inspect)
  // The mouse passes over zones all the time, so it only brings out symbols.
  const quiet = !pointer || (isZone(pointer.item) ? !pointer.keys : pointer.item.more)
  const pointed = quiet ? '' : idOf(pointer!.item)
  const focus = useFocus(m, picture, pointed || chosen || view.inspect)

  const rings = useRings(m, picture.plan)
  useLayoutEffect(() => {
    const element = canvas.current!
    ink.current = palette(element)
    const again = () => setRedraw((n) => n + 1)
    const resize = new ResizeObserver(() => {
      fitPixels(element)
      again()
    })
    resize.observe(element)
    const theme = new MutationObserver(again)
    theme.observe(element.closest('.app')!, { attributeFilter: ['class'] })
    void document.fonts.ready.then(again)
    return () => {
      resize.disconnect()
      theme.disconnect()
    }
  }, [])
  useLayoutEffect(() => {
    const ctx = canvas.current!.getContext('2d')!
    enter(ctx, viewport)
    drawMap(ctx, picture, viewport, sizeOf(canvas.current!), ink.current!, focus, rings)
  }, [picture, viewport.x, viewport.y, viewport.zoom, focus, redraw, rings])

  // Fit the map again after the grouping changed.
  const drawn = useRef({ picture, graph: m.graph })
  useEffect(() => {
    const last = drawn.current
    drawn.current = { picture, graph: m.graph }
    if (last.picture === picture) return
    setPointer(null)
    if (last.graph !== m.graph) return
    const frame = requestAnimationFrame(() => void fitView(fit))
    return () => cancelAnimationFrame(frame)
  }, [picture])

  const nodes = useMemo(
    (): Node[] => [
      {
        id: 'all',
        type: 'space',
        position: { x: 0, y: 0 },
        data: {},
        width: area.width,
        height: area.height,
        style: { pointerEvents: 'none' },
        focusable: false,
      },
    ],
    [area]
  )
  useSteady({ version: m.graph, nodes, places: wires.anchors }, view.inspect, fit, canvas)

  const show = (item: Tile | Zone) => {
    const duration = still ? 0 : 420
    setPointer(null)
    if (isZone(item)) return void fitBounds(item, { padding: 0.08, duration })
    const zoom = Math.max(0.85, Math.min(1.4, getZoom()))
    void setCenter(item.x + item.width / 2, item.y + item.height / 2, { zoom, duration })
  }
  // Fly to a symbol that was chosen outside the map, for example in the search.
  useEffect(() => {
    if (pressed.current === view.inspect) return
    pressed.current = view.inspect
    choose('')
    const item = wires.anchors.get(view.inspect)
    if (item) show(item)
  }, [view.inspect])

  const moved = useRef(0)
  const beads = useLoop(({ ctx, view: { zoom }, step, colorOf: resolve }) => {
    moved.current += step * 62
    if (!flow.on) return
    const lines =
      focus?.wires ??
      pickWires(picture, zoom, sizeOf(canvas.current!)).map((wire) => ({
        wire,
        color: colorOf(
          'node' in wire.source ? tints.symbols.get(wire.source.node.id) : tints.levels.get(wire.source.id)
        ),
      }))
    drawBeads(ctx, lines, zoom, moved.current, resolve)
  })

  const at = (event: { clientX: number; clientY: number }) => {
    const { x, y } = screenToFlowPosition({ x: event.clientX, y: event.clientY })
    return hit(area, x, y)
  }
  // The map can also move under a resting pointer, so look again once it stops.
  const mouse = useRef({ clientX: 0, clientY: 0 })
  const look = () => {
    const item = at(mouse.current)
    const box = canvas.current!.getBoundingClientRect()
    const [x, y] = [mouse.current.clientX - box.left, mouse.current.clientY - box.top]
    setPointer(item ? { item, x, y } : null)
  }
  const known = (id: string) => m.graph.areas.some((n) => n.id === id)
  const press = (item?: Tile | Zone) => {
    const id = item ? idOf(item) : ''
    if (item && !isZone(item) && item.more) {
      if (item.node.parent) m.showFull(item.node.parent)
      return
    }
    const node = item && (!isZone(item) || known(id)) ? id : ''
    choose(item && !node ? id : '')
    pressed.current = node
    m.update({ inspect: node }, true)
    if (node && window.innerWidth >= 880) m.showInspector(true)
  }
  const point = (item?: Tile | Zone) => {
    if (!item) return
    setPointer({ item, x: 0, y: 0, keys: true })
    void setViewport(reveal(viewport, item, sizeOf(canvas.current!)))
  }
  const start = () =>
    pointer?.item ??
    (view.inspect ? wires.anchors.get(view.inspect) : undefined) ??
    nearest(reachable(area, viewport.zoom), viewport, canvas.current!)
  const keys = (event: KeyboardEvent) => {
    if (event.target !== event.currentTarget) return
    const [step, zoom, item] = [stepOf(event), zoomOf(event), start()]
    const enter = event.key === 'Enter' || event.key === ' '
    if (!step && zoom === undefined && !enter && event.key !== 'Escape') return
    event.preventDefault()
    if (zoom === 0) return void fitView(fit)
    if (event.key === 'Escape') return press()
    if (!item) return
    if (step) {
      const items = reachable(area, viewport.zoom)
      return point(entrance(item, items) ?? neighbor(item, items, step) ?? item)
    }
    if (zoom) {
      const next = Math.max(0.02, Math.min(2.5, viewport.zoom * zoom))
      return void setCenter(item.x + item.width / 2, item.y + item.height / 2, { zoom: next })
    }
    if (isZone(item)) {
      press(item)
      show(item)
      return setPointer({ item, x: 0, y: 0, keys: true })
    }
    // A second Enter opens what the first one selected.
    const opens = view.inspect === item.node.id
    m.keyed.current = opens || item.more
    if (opens) m.focus(item.node.id)
    else press(item)
  }
  // Continue with the keyboard when this map replaces another one.
  useEffect(() => {
    if (m.keyed.current && document.activeElement === document.body)
      canvas.current!.parentElement!.querySelector<HTMLElement>('.react-flow')!.focus()
    m.keyed.current = false
  }, [])
  const degree = useMemo(() => {
    const count = new Map<string, [number, number]>()
    const add = (id: string, side: 0 | 1, by: number) => {
      if (!count.has(id)) count.set(id, [0, 0])
      count.get(id)![side] += by
    }
    for (const { from, to, count: by } of wires.symbols) {
      add(from, 1, by)
      add(to, 0, by)
    }
    return count
  }, [wires])
  const describe = (item: Tile | Zone) => {
    if (isZone(item)) return plural(item.total, 'symbol')
    if (item.more) return item.node.parent ? 'Open this part to see them' : 'Open a part to see them'
    const [incoming, outgoing] = degree.get(item.node.id) ?? [0, 0]
    return `${item.node.type} · ${incoming} incoming · ${outgoing} outgoing`
  }
  // The keyboard position follows its item when the map moves.
  const spot = pointer?.keys
    ? {
        x: viewport.x + pointer.item.x * viewport.zoom,
        y: viewport.y + pointer.item.y * viewport.zoom,
        height: pointer.item.height * viewport.zoom,
      }
    : { x: (pointer?.x ?? 0) + 14, y: pointer?.y ?? 0, height: 12 }
  const { marks, project } = m.work
  const mark = pointer && marks.get(isZone(pointer.item) ? pointer.item.id : pointer.item.node.id)
  const name = pointer ? (isZone(pointer.item) ? pointer.item.title : pointer.item.node.label) : ''
  return (
    <div
      className="full"
      data-active={pointed || chosen || view.inspect || undefined}
      data-links={focus?.wires.length ?? wires.symbols.length}
      data-fresh={m.fresh.size || undefined}
      data-work={rings[1].items.length || undefined}
      onDoubleClick={(event) => {
        if (!(event.target as Element).closest('.react-flow')) return
        const item = at(event)
        if (!item) return
        if (isZone(item)) show(item)
        else if (!item.more) m.focus(item.node.id)
      }}
    >
      <ReactFlow
        nodes={nodes}
        nodeTypes={types}
        fitView
        fitViewOptions={fit}
        minZoom={fit.minZoom}
        maxZoom={2.5}
        zoomOnDoubleClick={false}
        nodesDraggable={false}
        nodesFocusable={false}
        elementsSelectable={false}
        tabIndex={0}
        aria-label="Full map. Move with the arrow keys and select with Enter."
        onFocus={(event) => {
          if (event.target === event.currentTarget && event.target.matches(':focus-visible')) point(start())
        }}
        onBlur={() => setPointer(null)}
        onKeyDown={keys}
        deleteKeyCode={null}
        proOptions={{ hideAttribution: true }}
        style={{ cursor: pointer ? 'pointer' : undefined }}
        onPaneClick={(event) => press(at(event))}
        onPaneMouseMove={({ clientX, clientY }) => {
          mouse.current = { clientX, clientY }
          look()
        }}
        onMoveEnd={() => pointer && !pointer.keys && look()}
        onPaneMouseLeave={() => setPointer(null)}
      />
      <canvas
        ref={canvas}
        className="flow"
        role="img"
        aria-label={`Full map with ${plural(m.graph.nodes.length + m.graph.areas.length, 'symbol')} and ${plural(wires.symbols.length, 'link')}`}
      />
      <canvas ref={beads} className="flow" aria-hidden />
      {pointer?.keys && (
        <div
          className="full-cursor"
          style={{
            left: spot.x,
            top: spot.y,
            width: pointer.item.width * viewport.zoom,
            height: spot.height,
          }}
        />
      )}
      <p className="spoken" aria-live="polite">
        {pointer?.keys && name + ' · ' + describe(pointer.item)}
      </p>
      {pointer && (
        <div
          className="full-tip"
          style={{
            left: Math.max(8, Math.min(spot.x, (canvas.current?.clientWidth ?? 0) - 270)),
            top: Math.max(8, spot.y > 90 ? spot.y - 58 : spot.y + spot.height + 8),
          }}
        >
          <b>{name}</b>
          <small>{describe(pointer.item)}</small>
          {mark && project && <small>{describeMark(mark, project)}</small>}
        </div>
      )}
      <Zoom flow={flow} options={fit} />
    </div>
  )
}

export function FullMap({ m }: { m: MapState }) {
  const { graph, grouping, tints } = m
  const box = useRef<HTMLDivElement>(null)
  const [ratio, setRatio] = useState(0)
  const [chosen, choose] = useState('')
  useLayoutEffect(() => {
    const { clientWidth, clientHeight } = box.current!
    setRatio(Math.min(3, Math.max(0.6, (clientWidth * 0.94) / Math.max(1, clientHeight * 0.98 - 82))))
  }, [])
  const picture = useMemo((): Picture | undefined => {
    if (!ratio) return
    const area = plan(graph, grouping, ratio)
    return { plan: area, wires: wire(graph, area), tints }
  }, [graph, grouping, ratio, tints])
  // The legend lists the outermost colored parts.
  const parts = useMemo(() => {
    const found = new Map<string, { key: string; label: string; tone: string }>()
    for (const { key, label, tone } of [...tints.levels.values(), ...tints.symbols.values()])
      if (!found.has(key)) found.set(key, { key, label, tone })
    return [...found.values()].slice(0, 14)
  }, [tints])
  return (
    <>
      <div className="route-legend" role="group" aria-label="Map colors and groups">
        <label>
          <Group />
          <select
            aria-label="Group by"
            value={grouping}
            onChange={(e) => m.setGrouping(e.target.value as Grouping)}
          >
            {m.named && <option value="named">Groups</option>}
            <option value="folder">Folders</option>
          </select>
        </label>
        <div className="route-keys">
          {parts.map(({ key, label, tone }) => (
            <button
              key={key}
              aria-pressed={chosen === key}
              title={'Highlight ' + label}
              data-tone={tone}
              onClick={() => choose(chosen === key ? '' : key)}
            >
              <span>{label}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="graph dots" ref={box}>
        {picture && (
          <ReactFlowProvider>
            <Stage m={m} picture={picture} chosen={chosen} choose={choose} />
          </ReactFlowProvider>
        )}
      </div>
    </>
  )
}
