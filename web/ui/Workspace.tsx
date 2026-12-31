import { useEffect, useMemo, type ReactNode } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  PanelLeft,
  PanelRight,
  File,
  ChevronDown,
  Search,
  LockKeyhole,
  CircleCheck,
  Table2,
  Workflow,
  Boxes,
  SlidersHorizontal,
  AlertCircle,
  Bot,
  LoaderCircle,
  RefreshCw,
  CornerUpLeft,
  ArrowLeftRight,
} from 'lucide-react'
import { useMap, type MapState } from '../domain/useMap'
import { findCycle, plural, unavailable, weigh, type Session, type Source } from '../domain/model'
import { Logo } from './shell/App'
import { Inspector } from './panels/Inspector'
import { Tree } from './panels/Tree'
import { Dialogs } from './panels/Dialogs'
import { MapCanvas } from './canvas/Map'
import { Table } from './canvas/Table'
import { FullMap } from './canvas/full/FullMap'

type Props = {
  session: Session
  source: Source
  theme: ReactNode
  open: () => void
  close: () => void
  fail: (e: unknown) => void
}

export default function Workspace({ session, source, theme, open, close, fail }: Props) {
  const m = useMap(session, source)
  const {
    view,
    meta,
    history: { position, views },
    overlay,
  } = m
  useEffect(() => {
    function keys(e: KeyboardEvent) {
      if (e.key === 'Escape' && overlay) m.setOverlay('')
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        m.setOverlay('search')
      } else if (!overlay && e.altKey && ['ArrowLeft', 'ArrowRight'].includes(e.key)) {
        e.preventDefault()
        m.keyed.current = !!document.activeElement?.closest('.graph')
        m.move(e.key === 'ArrowLeft' ? -1 : 1)
      }
    }
    window.addEventListener('keydown', keys)
    return () => window.removeEventListener('keydown', keys)
  })
  return (
    <>
      <header>
        <Logo />
        <i />
        <button className="filename" onClick={() => m.setOverlay('file')}>
          <File />
          <span>{session.name}</span>
          <ChevronDown />
        </button>
        <div className="spacer" />
        <button className="searchbar" title="Search" onClick={() => m.setOverlay('search')}>
          <Search />
          <span>Search symbols or commands</span>
          <kbd>Ctrl K</kbd>
        </button>
        <div className="spacer" />
        <button title="Back" disabled={!position} onClick={() => m.move(-1)}>
          <ArrowLeft />
        </button>
        <button title="Forward" disabled={position === views.length - 1} onClick={() => m.move(1)}>
          <ArrowRight />
        </button>
        <i />
        {theme}
        {window.desktop && (
          <button
            title={session.sharing ? 'Revoke agent access' : 'Share with an agent'}
            disabled={session.audit !== 'verified'}
            className={session.sharing ? 'sharing' : ''}
            onClick={() => void window.desktop!.share(session.id).catch(fail)}
          >
            <Bot />
            {session.sharing ? 'Revoke' : 'Agent'}
          </button>
        )}
      </header>
      <main className="workspace">
        {m.tree && <Tree key={String(view.planned)} m={m} />}
        <section className="center">
          <div className="toolbar">
            <button
              title="Toggle structure"
              aria-pressed={m.tree}
              onClick={() => {
                m.showTree(!m.tree)
                if (window.innerWidth < 900) m.showInspector(false)
              }}
            >
              <PanelLeft />
            </button>
            <div className="toggle">
              <button aria-pressed={!view.table && view.mode !== 'full'} onClick={m.showMap}>
                <Workflow />
                Map
              </button>
              <button
                aria-pressed={!view.table && view.mode === 'full'}
                title="Show the whole project at once"
                onClick={() => (view.mode === 'full' ? m.update({ table: false }, true) : m.showFull())}
              >
                <Boxes />
                Full map
              </button>
              <button aria-pressed={view.table} onClick={() => m.update({ table: true }, true)}>
                <Table2 />
                Table
              </button>
            </div>
            <div className="spacer" />
            {meta.planned > 0 && (
              <button className="bordered" onClick={m.changeScope}>
                {view.planned ? 'Hide planned' : 'Include planned'} · {meta.planned}
              </button>
            )}
            <button className="bordered" onClick={() => m.setOverlay('filters')}>
              <SlidersHorizontal />
              Filters{view.exact ? ' · Exact' : ''}
            </button>
            <button
              title="Toggle details"
              aria-pressed={m.inspector}
              onClick={() => {
                m.showInspector(!m.inspector)
                if (window.innerWidth < 900) m.showTree(false)
              }}
            >
              <PanelRight />
            </button>
          </div>
          <Answer m={m} />
        </section>
        {m.inspector && <Inspector m={m} />}
      </main>
      <footer>
        <span>
          {session.audit === 'checking' ? <LoaderCircle /> : <CircleCheck className="mint" />}
          {session.audit === 'verified'
            ? 'Integrity verified'
            : session.audit === 'checking'
              ? 'Verification in progress'
              : 'Local preview'}
        </span>
        <button className="stats" onClick={() => m.setOverlay('file')}>
          {plural(meta.nodes, 'symbol')} · {plural(meta.edges, 'relationship')}
          {meta.missingParents + meta.droppedEdges > 0 && <AlertCircle className="warn" />}
        </button>
        {session.updated && (
          <span role="status">
            <RefreshCw className="mint" />
            Updated {new Date(session.updated).toLocaleTimeString()}
          </span>
        )}
        <div className="spacer" />
        <span>
          <LockKeyhole />
          Local · Read only
        </span>
      </footer>
      {overlay && <Dialogs m={m} open={open} close={close} />}
    </>
  )
}

function Answer({ m }: { m: MapState }) {
  const { view, graph, meta, result, update } = m
  const trace = view.mode === 'trace',
    impact = view.mode === 'impact',
    full = view.mode === 'full'
  const cycle = useMemo(() => (full ? [] : findCycle(graph, view.id)), [graph, full, view.id])
  const hidden = Object.values(graph.hidden ?? {}).reduce((sum, count) => sum + count, 0)
  if (!view.id && view.mode !== 'project' && !full)
    return (
      <div className="empty">
        {m.entries.busy ? (
          'Reading map…'
        ) : meta.planned === meta.nodes && meta.nodes > 0 ? (
          <button className="primary" onClick={m.changeScope}>
            Show planned symbols
          </button>
        ) : (
          m.roots.error || 'No symbols recorded.'
        )}
      </div>
    )
  const changeDepth = (depth: number) => update({ depth, inspect: '' })
  return (
    <>
      <div className="heading">
        <div className="row">
          <h1>
            {trace
              ? 'Trace path'
              : impact
                ? 'Potential impact'
                : full
                  ? 'Full map'
                  : graph.overview
                    ? 'Overview'
                    : 'Symbol focus'}
          </h1>
          {(trace || impact) && (
            <button onClick={() => m.focus(view.id)}>
              <CornerUpLeft />
              Focus
            </button>
          )}
        </div>
        <div className="settings">
          {(impact || graph.overview || full) && <strong>{view.id ? m.symbol?.label : meta.project}</strong>}
          {full && view.id && (
            <button onClick={() => m.showFull()}>
              <CornerUpLeft />
              Whole project
            </button>
          )}
          {trace && (
            <button onClick={() => update({ id: view.target, target: view.id, inspect: '' })}>
              <ArrowLeftRight />
              Reverse
            </button>
          )}
          {!trace && !impact && !full && (
            <select
              aria-label="Direction"
              value={view.direction}
              onChange={(e) => update({ direction: e.target.value as typeof view.direction, inspect: '' })}
            >
              <option value="both">Both directions</option>
              <option value="in">Incoming</option>
              <option value="out">Outgoing</option>
            </select>
          )}
          {!graph.overview && !full && !trace && (
            <select aria-label="Distance" value={view.depth} onChange={(e) => changeDepth(Number(e.target.value))}>
              {impact && <option value={0}>Any distance</option>}
              {[1, 2, 3].map((n) => (
                <option value={n} key={n}>
                  {(impact && n > 1 ? 'Up to ' : '') + plural(n, 'step')}
                </option>
              ))}
            </select>
          )}
          <button onClick={() => m.setOverlay('filters')}>
            {view.kinds.join(', ') || 'All relationships'}
            <ChevronDown />
          </button>
          <small>
            {graph.reach
              ? (graph.partial ? 'At least ' : '') +
                plural(graph.reach.total, 'caller') +
                (graph.reach.furthest > 1 ? ', up to ' + plural(graph.reach.furthest, 'step') + ' away' : '')
              : plural(graph.nodes.length + (full ? graph.areas.length : 0), 'symbol') +
                ' · ' +
                plural(weigh(graph.edges), 'link')}
            {hidden > 0 && ' · ' + hidden.toLocaleString() + ' more inside'}
            {!!graph.idle && graph.edges.length > 0 && ' · ' + graph.idle.toLocaleString() + ' without links'}
          </small>
        </div>
        {m.isPartial && (
          <div className="notice">
            <AlertCircle />
            {meta.producer === 'SCIP'
              ? 'SCIP references do not establish calls.'
              : 'Coverage is partial or unknown. Other links may exist.'}
          </div>
        )}
        {m.lost?.name && (
          <div className="notice" role="status">
            {m.lost.name} is no longer in the map.
          </div>
        )}
        {graph.partial && (
          <div className="notice">
            {full
              ? 'This project is too large to show every link. Open a part to see more.'
              : impact
                ? 'This result is incomplete. There may be more callers and links.'
                : 'Partial result. Narrow your filters or browse linked symbols in Details.'}
          </div>
        )}
        {!!cycle.length && (
          <details>
            <summary>Cycle found in these results</summary>
            {cycle.map((id) => graph.nodes.find((n) => n.id === id)?.label).join(' → ')}
          </details>
        )}
      </div>
      {result.busy && !result.loaded ? (
        <div className="empty">
          <button onClick={result.cancel}>Loading · Cancel</button>
        </div>
      ) : result.error.includes(unavailable) && !m.lost?.busy ? (
        <div className="empty">
          This symbol is no longer in the map.
          <button className="primary" onClick={() => m.showProject()}>
            Project overview
          </button>
        </div>
      ) : result.error && !result.loaded && !m.lost?.busy ? (
        <div className="empty">
          {result.error}
          <button onClick={result.more}>Retry</button>
        </div>
      ) : trace && !graph.path.length ? (
        <div className="empty">
          {graph.partial
            ? 'The search stopped before it found a route.'
            : 'No recorded route in this direction for these filters.'}
          <button className="primary" onClick={() => m.setOverlay('trace')}>
            Change destination
          </button>
        </div>
      ) : view.table ? (
        <Table m={m} />
      ) : full ? (
        <FullMap key={result.key} m={m} />
      ) : (
        <MapCanvas key={result.key} m={m} />
      )}
      {!result.busy && !result.error && !graph.edges.length && !trace && (
        <div className="no-links">
          {graph.overview || full
            ? 'No links between these parts for the current filters.'
            : 'No matching links recorded.'}
          <button onClick={() => update({ kinds: [], exact: false, direction: 'both' })}>
            See all relationship types
          </button>
        </div>
      )}
    </>
  )
}
