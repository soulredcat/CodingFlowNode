import { ReactFlow, useReactFlow, ReactFlowProvider, useViewport } from '@xyflow/react'
import { ArrowRight, Repeat2 } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { locationOf, plural, proof, pathTo, weigh, type SymbolNode, type Relation } from '../../domain/model'
import type { Folded } from '../../domain/groups'
import type { MapState } from '../../domain/useMap'
import { Kind } from '../panels/Tree'
import { layout } from './layout'
import { paint } from './paint'
import { Legend } from './Legend'
import { Link } from './Link'
import { Flow, useFlow } from './flow/Flow'
import { AreaBox } from './nodes/AreaBox'
import { Card, FoldedCard } from './nodes/Card'
import { Zoom } from './Zoom'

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
      void fitView({ padding: '6%', maxZoom: 1.15, duration: still ? 0 : 220 })
      if (level)
        document
          .querySelector<HTMLElement>('[data-level="' + CSS.escape(level) + '"] button')
          ?.focus({ preventScroll: true })
    })
    return () => cancelAnimationFrame(frame)
  }, [grouping, closed])
  return null
}

export function MapCanvas({ m }: { m: MapState }) {
  const { graph, view, routes, colorBy, grouping, closed, setClosed } = m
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
  const { nodes, edges } = useMemo(
    () => paint(scene, routes, { mode: colorBy, selected: selectedId, highlight, hovered, tints, toggle }),
    [scene, routes, colorBy, selectedId, highlight, hovered, tints, toggle]
  )
  const labels = new Map(graph.nodes.map((n) => [n.id, n.label]))
  const pairs = new Set(selected?.relations.map((e) => e.from + '\n' + e.to))
  return (
    <>
      <Legend m={m} scene={scene} highlight={highlight} select={setHighlight} />
      <div className="graph dots">
        <ReactFlowProvider>
          <ReactFlow
            nodes={nodes}
            edges={edges}
            nodeTypes={types}
            edgeTypes={linkTypes}
            fitView
            fitViewOptions={{ padding: '6%', maxZoom: 1.15 }}
            minZoom={0.15}
            maxZoom={2.5}
            nodesDraggable={false}
            nodesConnectable={false}
            elementsSelectable={false}
            deleteKeyCode={null}
            proOptions={{ hideAttribution: true }}
            onPaneClick={() => {
              setSelected(null)
              setHighlight('')
            }}
            onEdgeClick={(_, e) => setSelected(e.data as LinkData)}
            onNodeMouseEnter={(_, item) => {
              if (view.mode !== 'trace' && item.data.card) setHovered(String(item.data.card))
            }}
            onNodeMouseLeave={() => setHovered('')}
            onNodeClick={(_, item) => {
              setSelected(null)
              if (item.data.folded) toggle((item.data.folded as Folded).id)
              if (!item.data.symbol) return
              const id = (item.data.symbol as SymbolNode).id
              if (view.mode === 'focus' || view.mode === 'project') m.focus(id)
              else m.update({ inspect: id }, true)
              m.showInspector(true)
            }}
          />
          <Follow grouping={grouping} closed={closed} level={level} />
          {flow.on && <Flow scene={scene} edges={edges} />}
          <Zoom flow={flow} />
          <Scale />
        </ReactFlowProvider>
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

// A full map can load thousands of links. The filter searches all of them.
const rows = 500

export function Table({ m }: { m: MapState }) {
  const { view, graph } = m
  const symbols = new Map([...graph.areas, ...graph.nodes].map((n) => [n.id, n]))
  const [filter, setFilter] = useState('')
  const filtered = (s: string) => s.toLowerCase().includes(filter.toLowerCase())
  const matches = graph.edges.filter((e) =>
    filtered([symbols.get(e.from)!.label, symbols.get(e.to)!.label, e.type, e.label].join(' '))
  )
  const inspect = (id: string) => {
    m.update({ inspect: id }, true)
    m.showInspector(true)
  }
  return (
    <div className="table-area">
      <input
        placeholder="Filter loaded results"
        aria-label="Filter loaded results"
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
      />
      {view.mode === 'impact' ? (
        <table>
          <thead>
            <tr>
              <th>Caller</th>
              <th>Location</th>
              <th>Evidence</th>
            </tr>
          </thead>
          {[1, 2, 3].map((depth) => {
            const group = graph.nodes.filter(
              (n) => graph.distances[n.id] === depth && filtered(n.label + ' ' + n.file)
            )
            if (!group.length) return null
            return (
              <tbody key={depth}>
                <tr>
                  <th colSpan={3}>{depth === 1 ? 'Direct · 1 step' : 'Upstream · ' + depth + ' steps'}</th>
                </tr>
                {group.map((n) => {
                  const chain = pathTo(graph, view.id, n.id, true)
                  const certainty = proof(
                    graph.edges.filter((e) => chain.some((s, i) => e.from === s && e.to === chain[i + 1]))
                  )
                  return (
                    <tr
                      key={n.id}
                      className={n.id === view.inspect ? 'highlight' : ''}
                      onClick={() => inspect(n.id)}
                    >
                      <td>
                        <button data-tone={m.routes.get(n.id)?.tone}>
                          <Kind node={n} />
                          {n.label}
                        </button>
                      </td>
                      <td>{locationOf(n)}</td>
                      <td>
                        <Badge value={certainty} />
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            )
          })}
        </table>
      ) : (
        <table>
          <thead>
            <tr>
              <th>From</th>
              <th>To</th>
              <th>Relation</th>
              <th>Evidence</th>
            </tr>
          </thead>
          <tbody>
            {matches.slice(0, rows).map((e) => {
              const a = symbols.get(e.from)!,
                b = symbols.get(e.to)!
              return (
                <tr key={e.id} className={view.inspect === e.to ? 'highlight' : ''}>
                  <td>
                    <button
                      data-tone={m.routes.get(a.id)?.tone}
                      title={locationOf(a)}
                      onClick={() => inspect(e.from)}
                    >
                      {a.label}
                    </button>
                  </td>
                  <td>
                    <button
                      data-tone={m.routes.get(b.id)?.tone}
                      title={locationOf(b)}
                      onClick={() => inspect(e.to)}
                    >
                      {b.label}
                    </button>
                  </td>
                  <td>
                    {e.from === e.to && <Repeat2 />} {e.type}
                    {e.count && e.count > 1 ? ' × ' + e.count : ''} {e.label}
                  </td>
                  <td>
                    <Badge value={proof([e])} />
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}
      <p>
        {view.mode === 'impact'
          ? plural(Math.max(0, graph.nodes.length - 1), 'potential caller') + ' loaded'
          : plural(weigh(graph.edges), 'relationship') +
            ' loaded' +
            (matches.length > rows ? ` · Showing the first ${rows} rows. Use the filter to find others.` : '')}
      </p>
    </div>
  )
}
function Badge({ value }: { value: string }) {
  return (
    <small className={'badge ' + (value === 'Inferred' ? 'warn' : '')}>
      {value === 'Inferred' ? '≈ ' : ''}
      {value}
    </small>
  )
}
