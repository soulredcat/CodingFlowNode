import {
  Pin,
  PinOff,
  Workflow,
  CornerUpLeft,
  Route,
  X,
  LocateFixed,
  Copy,
  Check,
  GitBranch,
  Boxes,
} from 'lucide-react'
import { useState } from 'react'
import { isContainer, locationOf, plural, proof, type SymbolNode } from '../../domain/model'
import { wayFrom } from '../../domain/impact'
import { usePage, type MapState } from '../../domain/useMap'
import { Kind } from './Tree'
import { CallTree } from './CallTree'
import { Contents, Outside, Related } from './Links'
import { Working } from './Working'

function Project({ m }: { m: MapState }) {
  const { project, nodes, edges } = m.meta
  const whole: SymbolNode = { id: '', label: project, type: 'project', children: true }
  return (
    <aside className="inspector">
      <div className="row">
        <h2>Project details</h2>
        <button title="Hide details" onClick={() => m.showInspector(false)}>
          <X />
        </button>
      </div>
      <div className="symbol">
        <small>
          <Boxes />
          project
        </small>
        <h2>{project}</h2>
        <p>
          {plural(nodes, 'symbol')} and {plural(edges, 'relationship')}. Choose a part to look inside.
        </p>
      </div>
      <Contents m={m} n={whole} />
    </aside>
  )
}

export function Inspector({ m }: { m: MapState }) {
  return ['project', 'full'].includes(m.view.mode) && !m.view.inspect ? <Project m={m} /> : <Details m={m} />
}

function Details({ m }: { m: MapState }) {
  const { view, graph } = m
  const [copied, setCopied] = useState(false)
  const active = view.inspect || view.id
  const detail = usePage(m.source, view.inspect ? { op: 'detail', id: active, planned: view.planned } : undefined)
  const n = view.inspect ? (detail.data.nodes[0] ?? graph.nodes.find((n) => n.id === active)) : m.symbol
  if (!n) return null
  const path =
    view.mode === 'trace' ? graph.path : view.mode === 'impact' && view.inspect ? wayFrom(m.ways, active) : []
  const pinned = m.pinned.some((p) => p.id === active)
  const holds = isContainer(n)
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
          <small>{plural(path.length - 1, 'step')}</small>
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
        <button className="parent" onClick={() => (n.parent ? m.open(n.parent) : m.showProject())}>
          <CornerUpLeft />
          {n.parent ? 'Go to parent' : 'Project overview'}
        </button>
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
        {m.meta.kinds.includes('calls') && !holds && <CallTree key={active} m={m} node={n} />}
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
        {holds && !(view.mode === 'full' && view.id === active) && (
          <button className="wide" onClick={() => m.showFull(active)}>
            <Boxes />
            Full map of this part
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
      <Working m={m} id={active} />
      {n.children && <Contents key={n.id} m={m} n={n} />}
      {holds ? (
        <Outside m={m} node={n} />
      ) : (
        <>
          <Related m={m} node={n} direction="in" />
          <Related m={m} node={n} direction="out" />
        </>
      )}
    </aside>
  )
}
