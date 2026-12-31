import { ReactFlow, useReactFlow, ReactFlowProvider, useViewport } from '@xyflow/react'
import { ArrowRight } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { proof, type SymbolNode, type Relation } from '../../domain/model'
import type { Folded } from '../../domain/groups'
import type { MapState } from '../../domain/useMap'
import { layout } from './layout'
import { paint } from './paint'
import { useKeys } from './keys'
import { Legend } from './Legend'
import { Link } from './Link'
import { Flow, useFlow } from './flow/Flow'
import { AreaBox } from './nodes/AreaBox'
import { Card, FoldedCard } from './nodes/Card'
import { useSteady } from './steady'
import { usual, Zoom } from './Zoom'

const types = { card: Card, folded: FoldedCard, area: AreaBox }
const linkTypes = { link: Link }
type LinkData = { relations: Relation[]; title: string; tone: string }

// Text on a small map would be too small to read. Below this zoom the cards drop everything but the name,
// and --read holds the size a name needs to appear 12 pixels tall on screen.
function Scale() {
  const { zoom } = useViewport()
  const read = zoom < 0.65 ? Math.ceil(12 / zoom) : 0
  const mark = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    const graph = mark.current!.closest<HTMLElement>('.graph')!
    graph.dataset.far = String(read > 0)
    graph.style.setProperty('--read', read + 'px')
  }, [read])
  return <i ref={mark} hidden />
}

// Keep the whole map and the keyboard position in view after a group opens or folds.
function Follow({ grouping, closed, level }: { grouping: string; closed: ReadonlySet<string>; level: string }) {
  const { fitView } = useReactFlow()
  const mounted = useRef(false)
  useEffect(() => {
    if (!mounted.current) {
      mounted.current = true
      return
    }
    const frame = requestAnimationFrame(() => {
      const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      void fitView({ ...usual, duration: still ? 0 : 220 })
      if (level)
        document
          .querySelector<HTMLElement>('[data-level="' + CSS.escape(level) + '"] button')
          ?.focus({ preventScroll: true })
    })
    return () => cancelAnimationFrame(frame)
  }, [grouping, closed])
  return null
}

export const MapCanvas = ({ m }: { m: MapState }) => (
  <ReactFlowProvider>
    <Canvas m={m} />
  </ReactFlowProvider>
)

function Canvas({ m }: { m: MapState }) {
  const { graph, fresh, view, routes, colorBy, grouping, closed, setClosed } = m
  const tints = m.tints.levels
  const [highlight, setHighlight] = useState('')
  const [hovered, setHovered] = useState('')
  const [selected, setSelected] = useState<LinkData | null>(null)
  const [level, setLevel] = useState('')
  const flow = useFlow()
  const scene = useMemo(() => layout(graph, routes, grouping, closed), [graph, routes, grouping, closed])
  const toggle = useCallback(
    (id: string) => {
      setLevel(id)
      setSelected(null)
      setHovered('')
      setClosed((current) => {
        const next = new Set(current)
        if (!next.delete(id)) next.add(id)
        return next
      })
    },
    [setClosed]
  )
  const selectedId = view.inspect || view.id
  const hover = (id: string) => setHovered(view.mode === 'trace' ? '' : id)
  const open = ({ id }: SymbolNode) => {
    setSelected(null)
    if (view.mode === 'focus' || view.mode === 'project') {
      m.keyed.current = id !== view.id && !!document.activeElement?.matches('.card:focus-visible')
      m.focus(id)
    } else m.update({ inspect: id }, true)
    m.showInspector(true)
  }
  const { stop, props } = useKeys(m, scene, { selected: selectedId, open, hover })
  const { nodes, edges } = useMemo(
    () =>
      paint(scene, routes, {
        mode: colorBy,
        selected: selectedId,
        highlight,
        hovered,
        stop,
        tints,
        toggle,
        fresh,
        work: m.work,
      }),
    [scene, routes, colorBy, selectedId, highlight, hovered, stop, tints, toggle, fresh, m.work.marks]
  )
  const places = useMemo(
    () => new Map(scene.cards.map(({ id, x, y }) => [id, { x, y, width: scene.width, height: scene.size }])),
    [scene]
  )
  useSteady({ version: graph, nodes, places }, selectedId, usual, props.ref)
  // The note about a link belongs to the version of the file it came from.
  useEffect(() => setSelected(null), [graph])
  const labels = new Map(graph.nodes.map((n) => [n.id, n.label]))
  const pairs = new Set(selected?.relations.map((e) => e.from + '\n' + e.to))
  return (
    <>
      <Legend m={m} scene={scene} highlight={highlight} select={setHighlight} />
      <div className="graph dots" {...props}>
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={types}
          edgeTypes={linkTypes}
          fitView
          fitViewOptions={usual}
          minZoom={usual.minZoom}
          maxZoom={2.5}
          nodesDraggable={false}
          nodesConnectable={false}
          nodesFocusable={false}
          edgesFocusable={false}
          elementsSelectable={false}
          deleteKeyCode={null}
          proOptions={{ hideAttribution: true }}
          onPaneClick={() => {
            setSelected(null)
            setHighlight('')
          }}
          onEdgeClick={(_, e) => setSelected(e.data as LinkData)}
          onNodeMouseEnter={(_, item) => hover(String(item.data.card ?? ''))}
          onNodeMouseLeave={() => setHovered('')}
          onNodeClick={(_, item) => {
            setSelected(null)
            if (item.data.folded) toggle((item.data.folded as Folded).id)
            if (item.data.symbol) open(item.data.symbol as SymbolNode)
          }}
        />
        <Follow grouping={grouping} closed={closed} level={level} />
        {flow.on && <Flow scene={scene} edges={edges} />}
        <Zoom flow={flow} />
        <Scale />
        {scene.limited && (
          <button className="limit" onClick={() => m.update({ table: true })}>
            Dense map · Show all loaded rows <ArrowRight />
          </button>
        )}
        {selected && (
          <section className="edge-note" data-tone={selected.tone}>
            <button onClick={() => setSelected(null)}>Close</button>
            <strong>{selected.title}</strong>
            {selected.relations.map((e) => (
              <p key={e.id}>
                {pairs.size > 1 && labels.get(e.from) + ' → ' + labels.get(e.to) + ' · '}
                {e.type}
                {e.count && e.count > 1 ? ' × ' + e.count : ''} · {proof([e])} {e.label}
              </p>
            ))}
          </section>
        )}
      </div>
    </>
  )
}
