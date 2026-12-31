import {
  ReactFlow,
  Handle,
  Position,
  useReactFlow,
  ReactFlowProvider,
  useViewport,
  type NodeProps,
} from '@xyflow/react'
import { Minus, Plus, Maximize, ArrowRight, Repeat2, Palette, CircleDot } from 'lucide-react'
import { useMemo, useState } from 'react'
import { locationOf, proof, pathTo, type SymbolNode, type Relation } from '../../domain/model'
import type { MapState } from '../../domain/useMap'
import { Kind } from '../panels/Tree'
import { linkTone, legendEntries, type Route, type ColorMode } from '../../domain/routes'
import { layout, paint } from './layout'
import { Link } from './Link'

function Card({ data }: NodeProps) {
  const symbol = data.symbol as SymbolNode
  const route = data.route as Route
  return (
    <div
      className={['card', data.active && 'active', data.compact && 'compact', symbol.planned && 'planned']
        .filter(Boolean)
        .join(' ')}
      data-tone={route.tone}
      data-role={route.role}
      title={symbol.label + ' · ' + locationOf(symbol) + ' · ' + route.role}
    >
      <Handle type="target" position={Position.Left} />
      <div className="route-role">
        {data.step ? String(data.step) + ' · ' : ''}
        {route.role}
        {!!data.active && <CircleDot aria-label="Selected" />}
      </div>
      <div>
        <Kind node={symbol} />
        <strong>{symbol.label}</strong>
      </div>
      <span>
        {symbol.planned ? 'Planned · ' : ''}
        {locationOf(symbol).split(/[\\/]/).at(-1)}
      </span>
      <Handle type="source" position={Position.Right} />
    </div>
  )
}
const types = { card: Card }
const linkTypes = { link: Link }

function Zoom() {
  const { zoomIn, zoomOut, fitView } = useReactFlow()
  const { zoom } = useViewport()
  return (
    <div className="zoom">
      <button title="Zoom out" onClick={() => zoomOut()}>
        <Minus />
      </button>
      <span>{Math.round(zoom * 100)}%</span>
      <button title="Zoom in" onClick={() => zoomIn()}>
        <Plus />
      </button>
      <i />
      <button title="Fit to screen" onClick={() => fitView({ padding: '6%', maxZoom: 1.2 })}>
        <Maximize />
      </button>
    </div>
  )
}

function Legend({ m, highlight, select }: { m: MapState; highlight: string; select: (key: string) => void }) {
  const entries = legendEntries(m.graph.nodes.slice(0, 40).map((n) => m.routes.get(n.id)!))
  return (
    <div className="route-legend" role="group" aria-label="Map colors">
      <label>
        <Palette />
        <select
          aria-label="Color by"
          value={m.colorBy}
          onChange={(e) => {
            select('')
            m.setColorBy(e.target.value as ColorMode)
          }}
        >
          <option value="role">Role</option>
          <option value="file">File</option>
        </select>
      </label>
      <div className="route-keys">
        {entries.map(({ key, label, tone }) => (
          <button
            key={key}
            aria-pressed={highlight === key}
            title={'Highlight ' + key.replace(/^file:/, '')}
            data-tone={tone}
            onClick={() => select(highlight === key ? '' : key)}
          >
            <span>{label}</span>
          </button>
        ))}
      </div>
    </div>
  )
}

export function MapCanvas({ m }: { m: MapState }) {
  const { graph, view, routes, colorBy } = m
  const [highlight, setHighlight] = useState('')
  const [hovered, setHovered] = useState('')
  const [selected, setSelected] = useState<Relation[]>([])
  const scene = useMemo(() => layout(graph, routes), [graph, routes])
  const selectedId = view.inspect || view.id
  const { nodes, edges } = useMemo(
    () => paint(scene, routes, { mode: colorBy, selected: selectedId, highlight, hovered }),
    [scene, routes, colorBy, selectedId, highlight, hovered]
  )
  const labels = new Map(graph.nodes.map((n) => [n.id, n.label]))
  const edge = selected[0]
  return (
    <>
      <Legend m={m} highlight={highlight} select={setHighlight} />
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
              setSelected([])
              setHighlight('')
            }}
            onEdgeClick={(_, e) => setSelected(e.data!.group as Relation[])}
            onNodeMouseEnter={(_, item) => {
              if (view.mode !== 'trace') setHovered((item.data.symbol as SymbolNode).id)
            }}
            onNodeMouseLeave={() => setHovered('')}
            onNodeClick={(_, item) => {
              setSelected([])
              const id = (item.data.symbol as SymbolNode).id
              if (view.mode === 'focus') m.focus(id)
              else m.update({ inspect: id }, true)
              m.showInspector(true)
            }}
          />
          <Zoom />
        </ReactFlowProvider>
        {scene.limited && (
          <button className="limit" onClick={() => m.update({ table: true })}>
            Dense map · Show all loaded rows <ArrowRight />
          </button>
        )}
        {edge && (
          <section
            className="edge-note"
            data-tone={linkTone(routes.get(edge.from)!, routes.get(edge.to)!, colorBy)}
          >
            <button onClick={() => setSelected([])}>Close</button>
            <strong>
              {labels.get(edge.from)} → {labels.get(edge.to)}
            </strong>
            {selected.map((e) => (
              <p key={e.id}>
                {e.type} · {proof([e])} {e.label}
              </p>
            ))}
          </section>
        )}
      </div>
    </>
  )
}

export function Table({ m }: { m: MapState }) {
  const { view, graph } = m
  const symbols = new Map(graph.nodes.map((n) => [n.id, n]))
  const [filter, setFilter] = useState('')
  const filtered = (s: string) => s.toLowerCase().includes(filter.toLowerCase())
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
            {graph.edges.map((e) => {
              const a = symbols.get(e.from)!,
                b = symbols.get(e.to)!
              if (!filtered([a.label, b.label, e.type, e.label].join(' '))) return null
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
                    {e.from === e.to && <Repeat2 />} {e.type} {e.label}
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
          ? Math.max(0, graph.nodes.length - 1) + ' potential callers loaded'
          : graph.edges.length + ' relationships loaded'}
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
