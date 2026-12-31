import {
  ReactFlow,
  Handle,
  Position,
  MarkerType,
  useReactFlow,
  ReactFlowProvider,
  useViewport,
  type NodeProps,
  type Edge,
} from '@xyflow/react'
import { Minus, Plus, Maximize, ArrowRight, Repeat2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { locationOf, proof, pathTo, type SymbolNode, type Relation, type Answer } from '../../domain/model'
import type { MapState } from '../../domain/useMap'
import { Kind } from '../panels/Tree'

function Card({ data }: NodeProps) {
  const symbol = data.symbol as SymbolNode
  return (
    <div
      className={'card ' + (data.active ? 'active ' : '') + (symbol.planned ? 'planned' : '')}
      title={symbol.label + ' · ' + locationOf(symbol)}
    >
      <Handle type="target" position={Position.Left} />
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

function layer(a: Answer, start: string, n: SymbolNode) {
  if (a.path.length) return a.path.indexOf(n.id)
  if (n.id === start) return 0
  const incoming = pathTo(a, n.id, start).length > 1
  return (incoming ? -1 : 1) * (a.distances[n.id] ?? 1)
}
function layout(a: Answer, start: string, selected: string) {
  const items = a.nodes.slice(0, 40)
  const ids = new Map(items.map((n, i) => [n.id, 's' + i]))
  const ranks = items.map((n) => layer(a, start, n))
  const offsets = new Map<number, number>()
  const nodes = items.map((symbol, i) => {
    const rank = ranks[i]
    const row = offsets.get(rank) || 0
    offsets.set(rank, row + 1)
    const count = ranks.filter((x) => x === rank).length
    const staircase = items.length <= 4 && new Set(ranks).size === items.length
    return {
      id: ids.get(symbol.id)!,
      type: 'card',
      data: { symbol, active: symbol.id === selected },
      position: { x: rank * (staircase ? 311 : 350), y: staircase ? rank * 164 : (row - (count - 1) / 2) * 132 },
      width: 244,
      height: 86,
      ariaLabel: symbol.label,
    }
  })
  const groups = new Map<string, Relation[]>()
  for (const edge of a.edges) {
    if (!ids.has(edge.from) || !ids.has(edge.to)) continue
    const key = JSON.stringify([edge.from, edge.to, edge.type])
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key)!.push(edge)
  }
  const edges: Edge[] = Array.from(groups.values())
    .slice(0, 80)
    .map((group, i) => {
      const e = group[0]
      const certainty = proof(group)
      const label = [
        certainty === 'Inferred' ? '≈' : certainty === 'Unspecified' ? '?' : '',
        e.type === 'calls' ? '' : e.type,
        group.length > 1 ? '×' + group.length : '',
      ]
        .filter(Boolean)
        .join(' ')
      return {
        id: 'e' + i,
        source: ids.get(e.from)!,
        target: ids.get(e.to)!,
        type: 'smoothstep',
        data: { group },
        label,
        ariaLabel: e.type + ' · ' + certainty,
        labelStyle: { fill: 'var(--text)', fontWeight: 600 },
        labelBgStyle: { fill: 'var(--panel)' },
        labelBgPadding: [7, 5],
        style: {
          stroke: 'var(--accent)',
          strokeWidth: 2,
          strokeDasharray: e.type === 'calls' ? undefined : '5 4',
        },
        markerEnd: { type: MarkerType.ArrowClosed, color: 'var(--accent)', width: 18, height: 18 },
      }
    })
  return { nodes, edges, limited: items.length < a.nodes.length || groups.size > edges.length }
}

export function MapCanvas({ m }: { m: MapState }) {
  const { graph, view } = m
  const [selected, setSelected] = useState<Relation[]>([])
  const { nodes, edges, limited } = useMemo(
    () => layout(graph, view.id, view.inspect || view.id),
    [graph, view.id, view.inspect]
  )
  const labels = new Map(graph.nodes.map((n) => [n.id, n.label]))
  const edge = selected[0]
  return (
    <div className="graph dots">
      <ReactFlowProvider>
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={types}
          fitView
          fitViewOptions={{ padding: '6%', maxZoom: 1.15 }}
          minZoom={0.15}
          maxZoom={2.5}
          nodesDraggable={false}
          nodesConnectable={false}
          elementsSelectable={false}
          deleteKeyCode={null}
          proOptions={{ hideAttribution: true }}
          onPaneClick={() => setSelected([])}
          onEdgeClick={(_, e) => setSelected(e.data!.group as Relation[])}
          onNodeClick={(_, item) => {
            const id = (item.data.symbol as SymbolNode).id
            if (view.mode === 'focus') m.focus(id)
            else m.update({ inspect: id }, true)
            m.showInspector(true)
          }}
        />
        <Zoom />
      </ReactFlowProvider>
      {limited && (
        <button className="limit" onClick={() => m.update({ table: true })}>
          Dense map · Show all loaded rows <ArrowRight />
        </button>
      )}
      {edge && (
        <section className="edge-note">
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
                        <button>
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
                    <button title={locationOf(a)} onClick={() => inspect(e.from)}>
                      {a.label}
                    </button>
                  </td>
                  <td>
                    <button title={locationOf(b)} onClick={() => inspect(e.to)}>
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
