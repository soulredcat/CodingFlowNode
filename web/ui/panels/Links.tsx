import { ArrowUpRight } from 'lucide-react'
import { locationOf, proof, weigh, type Relation, type SymbolNode } from '../../domain/model'
import { usePage, type MapState } from '../../domain/useMap'
import { Kind } from './Tree'

export function Contents({ m, n }: { m: MapState; n: SymbolNode }) {
  const children = usePage(m.source, { op: 'children', id: n.id, planned: m.view.planned })
  return (
    <section className="related">
      <div className="row">
        <h3>Contents</h3>
        <small>
          {children.data.nodes.length}
          {children.data.more ? '+' : ''}
        </small>
      </div>
      {children.data.nodes.map((item) => (
        <button key={item.id} onClick={() => m.open(item.id)}>
          <Kind node={item} />
          <div>
            <b>{item.label}</b>
            <small>{item.type}</small>
          </div>
          <ArrowUpRight />
        </button>
      ))}
      {children.error && <small>{children.error}</small>}
      {children.data.more && (
        <button disabled={children.busy} onClick={children.more}>
          Load more
        </button>
      )}
    </section>
  )
}

type Direction = 'in' | 'out'
type Page = { busy: boolean; error: string; more?: () => void }
type Row = { node: SymbolNode; edges: Relation[] }

function Rows({
  m,
  title,
  own,
  direction,
  rows,
  page,
}: {
  m: MapState
  title: string
  own: string
  direction: Direction
  rows: Row[]
  page: Page
}) {
  return (
    <section className="related">
      <div className="row">
        <h3>{title}</h3>
        <small>
          {rows.length}
          {page.more ? '+' : ''}
        </small>
      </div>
      {rows.map(({ node: n, edges }) => {
        const tone = n.id === own ? 'rose' : n.type === 'external' ? 'amber' : direction === 'in' ? 'blue' : 'mint'
        const count = weigh(edges)
        return (
          <button
            key={n.id}
            title={locationOf(n)}
            data-tone={m.routes.get(n.id)?.tone ?? tone}
            onClick={() => m.open(n.id)}
          >
            <Kind node={n} />
            <div>
              <b>{n.label}</b>
              <small>{n.file ? locationOf(n) : n.id}</small>
              <small>
                {[...new Set(edges.map((e) => e.type))].join(', ')} · {proof(edges)}
                {count > 1 ? ' × ' + count : ''}
              </small>
            </div>
            <ArrowUpRight />
          </button>
        )
      })}
      {!rows.length && <small>{page.busy ? 'Loading…' : page.error || 'None recorded for these filters.'}</small>}
      {page.more && (
        <button disabled={page.busy} onClick={page.more}>
          Load more
        </button>
      )}
    </section>
  )
}

function gather(pairs: [SymbolNode, Relation][]) {
  const rows = new Map<string, Row>()
  for (const [node, edge] of pairs) {
    if (!rows.has(node.id)) rows.set(node.id, { node, edges: [] })
    rows.get(node.id)!.edges.push(edge)
  }
  return [...rows.values()]
}

// Symbols linked directly to one function.
export function Related({ m, direction, node }: { m: MapState; direction: Direction; node: SymbolNode }) {
  const { kinds, exact, planned } = m.view
  const page = usePage(m.source, { op: 'neighbors', id: node.id, direction, kinds, exact, planned })
  const calls = kinds.length > 0 && kinds.every((kind) => m.flow.includes(kind))
  const title = direction === 'in' ? (calls ? 'Called by' : 'Incoming') : calls ? 'Calls' : 'Outgoing'
  const rows = gather(page.data.nodes.map((n, i) => [n, page.data.edges[i]]))
  return (
    <Rows
      m={m}
      title={title}
      own={node.id}
      direction={direction}
      rows={rows}
      page={{ busy: page.busy, error: page.error, more: page.data.more ? page.more : undefined }}
    />
  )
}

// What the contents of a folder, file or class use, and what uses them.
export function Outside({ m, node }: { m: MapState; node: SymbolNode }) {
  const { kinds, exact, planned, id, mode } = m.view
  const shown = mode === 'focus' && id === node.id && m.view.direction === 'both'
  const loaded = usePage(
    m.source,
    shown ? undefined : { op: 'focus', id: node.id, kinds, exact, planned, depth: 1, direction: 'both' }
  )
  const { data, busy, error } = shown ? m.result : loaded
  const nodes = new Map(data.nodes.map((n) => [n.id, n]))
  const rows = (near: 'from' | 'to', far: 'from' | 'to') =>
    gather(
      data.edges
        .filter((e) => !data.distances[e[near]] && data.distances[e[far]])
        .map((e) => [nodes.get(e[far])!, e])
    )
  const common = { m, own: node.id, page: { busy, error } }
  return (
    <>
      <Rows {...common} title="Used by" direction="in" rows={rows('to', 'from')} />
      <Rows {...common} title="Uses" direction="out" rows={rows('from', 'to')} />
    </>
  )
}
