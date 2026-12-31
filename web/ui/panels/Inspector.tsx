import {
  Pin,
  PinOff,
  Workflow,
  ArrowUpRight,
  CornerUpLeft,
  Route,
  X,
  LocateFixed,
  Copy,
  Check,
  GitBranch,
} from 'lucide-react'
import { useState } from 'react'
import { locationOf, pathTo, proof, type SymbolNode } from '../../domain/model'
import { usePage, type MapState } from '../../domain/useMap'
import { Kind } from './Tree'
import { CallTree } from './CallTree'

function Contents({ m, n }: { m: MapState; n: SymbolNode }) {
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
        <button key={item.id} onClick={() => m.focus(item.id)}>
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

function Related({ m, direction, node }: { m: MapState; direction: 'in' | 'out'; node: SymbolNode }) {
  const { view } = m
  const page = usePage(m.source, {
    op: 'neighbors',
    id: node.id,
    direction,
    kinds: view.kinds,
    exact: view.exact,
    planned: view.planned,
  })
  const calls = view.kinds.length === 1 && view.kinds[0] === 'calls'
  const title = direction === 'in' ? (calls ? 'Called by' : 'Incoming') : calls ? 'Calls' : 'Outgoing'
  const grouped = new Map<string, { node: SymbolNode; indexes: number[] }>()
  page.data.nodes.forEach((n, i) => {
    if (!grouped.has(n.id)) grouped.set(n.id, { node: n, indexes: [] })
    grouped.get(n.id)!.indexes.push(i)
  })
  return (
    <section className="related">
      <div className="row">
        <h3>{title}</h3>
        <small>
          {grouped.size}
          {page.data.more ? '+' : ''}
        </small>
      </div>
      {Array.from(grouped.values()).map(({ node: n, indexes }) => {
        const edges = indexes.map((i) => page.data.edges[i])
        const certainty = proof(edges)
        const tone =
          n.id === node.id ? 'rose' : n.type === 'external' ? 'amber' : direction === 'in' ? 'blue' : 'mint'
        return (
          <button
            key={n.id}
            title={locationOf(n)}
            data-tone={m.routes.get(n.id)?.tone ?? tone}
            onClick={() => m.focus(n.id)}
          >
            <Kind node={n} />
            <div>
              <b>{n.label}</b>
              <small>{n.file ? locationOf(n) : n.id}</small>
              <small>
                {[...new Set(edges.map((e) => e.type))].join(', ')} · {certainty}
                {indexes.length > 1 ? ' × ' + indexes.length : ''}
              </small>
            </div>
            <ArrowUpRight />
          </button>
        )
      })}
      {!grouped.size && <small>{page.busy ? 'Loading…' : page.error || 'None recorded for these filters.'}</small>}
      {page.data.more && (
        <button disabled={page.busy} onClick={page.more}>
          Load more
        </button>
      )}
    </section>
  )
}

export function Inspector({ m }: { m: MapState }) {
  const { view, graph } = m
  const [copied, setCopied] = useState(false)
  const active = view.inspect || view.id
  const detail = usePage(m.source, view.inspect ? { op: 'detail', id: active, planned: view.planned } : undefined)
  const n = view.inspect ? (detail.data.nodes[0] ?? graph.nodes.find((n) => n.id === active)) : m.symbol
  if (!n) return null
  const path =
    view.mode === 'trace'
      ? graph.path
      : view.mode === 'impact' && view.inspect
        ? pathTo(graph, view.id, active, true)
        : []
  const pinned = m.pinned.some((p) => p.id === active)
  return (
    <aside className="inspector">
      <div className="row">
        <h2>{path.length ? 'Path details' : 'Symbol details'}</h2>
        <button title="Hide details" onClick={() => m.showInspector(false)}>
          <X />
        </button>
      </div>
      {path.length > 0 && (
        <section className="timeline">
          <small>{path.length - 1} steps</small>
          {path.map((id, i) => {
            const symbol = graph.nodes.find((s) => s.id === id)!
            const steps = graph.edges.filter((e) => e.from === id && e.to === path[i + 1])
            return (
              <button
                key={id}
                data-tone={m.routes.get(id)?.tone}
                className={active === id ? 'chosen' : ''}
                onClick={() => m.update({ inspect: id }, true)}
              >
                <span>{i + 1}</span>
                <div>
                  <b>{symbol.label}</b>
                  <small>{locationOf(symbol)}</small>
                  {steps.length > 0 && (
                    <small>
                      {steps[0].type} · {proof(steps)}
                    </small>
                  )}
                </div>
              </button>
            )
          })}
        </section>
      )}
      <div className="symbol">
        {n.parent && (
          <button className="parent" onClick={() => m.focus(n.parent!)}>
            <CornerUpLeft />
            Go to parent
          </button>
        )}
        <small>
          <Kind node={n} />
          {n.type}
          {n.planned ? ' · Planned' : ''}
        </small>
        <h2>{n.label}</h2>
        <button
          className="copy"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(n.file ? locationOf(n) : n.id)
              setCopied(true)
              setTimeout(() => setCopied(false), 1200)
            } catch {
              setCopied(false)
            }
          }}
        >
          {n.file ? locationOf(n) : n.id}
          {copied ? <Check /> : <Copy />}
        </button>
        {n.summary && <p>{n.summary}</p>}
        {n.signature && <pre>{n.signature}</pre>}
      </div>
      <div className="actions">
        {m.meta.kinds.includes('calls') && <CallTree key={active} m={m} node={n} />}
        {view.mode === 'impact' && view.table ? (
          <button className="primary" onClick={() => m.update({ table: false })}>
            <Workflow />
            Show on map
          </button>
        ) : (
          <button className="primary" onClick={() => m.impact(active)}>
            <GitBranch />
            Potential impact
          </button>
        )}
        {active !== view.id || view.mode !== 'focus' ? (
          <button onClick={() => m.focus(active)}>
            <LocateFixed />
            Focus here
          </button>
        ) : (
          <button onClick={() => m.setOverlay('trace')}>
            <Route />
            Trace path
          </button>
        )}
        <button title={pinned ? 'Unpin' : 'Pin symbol'} onClick={() => m.pin(n)}>
          {pinned ? <PinOff /> : <Pin />}
          {pinned ? 'Unpin' : 'Pin'}
        </button>
      </div>
      {n.children && <Contents key={n.id} m={m} n={n} />}
      <Related m={m} node={n} direction="in" />
      <Related m={m} node={n} direction="out" />
    </aside>
  )
}
