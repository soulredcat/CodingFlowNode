import { useEffect, type ReactNode } from 'react'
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
  ListChecks,
  Boxes,
  SlidersHorizontal,
  AlertCircle,
  Bot,
  LoaderCircle,
  RefreshCw,
} from 'lucide-react'
import { useMap } from '../domain/useMap'
import { plural, type ProjectSource, type Session, type Source } from '../domain/model'
import { Logo } from './shell/Landing'
import { Inspector } from './panels/Inspector'
import { Tree } from './panels/Tree'
import { Dialogs } from './panels/Dialogs'
import { Answer } from './Answer'
import { ProjectView } from './project/ProjectView'

type Props = {
  session: Session
  source: Source
  project?: ProjectSource
  theme: ReactNode
  open: () => void
  close: () => void
  fail: (e: unknown) => void
}

export default function Workspace({ session, source, project, theme, open, close, fail }: Props) {
  const m = useMap(session, source, project)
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
        <div className="toggle" role="group" aria-label="Mode">
          <button aria-pressed={!view.page} title="Explore the code map" onClick={() => m.update({ page: '' })}>
            <Workflow />
            Nodes
          </button>
          <button
            aria-pressed={!!view.page}
            title="Goals, roadmap, tasks and agents"
            onClick={() => m.update({ page: m.lastPage })}
          >
            <ListChecks />
            Project
            {m.work.active > 0 && <b aria-label={m.work.active + ' in progress'}>{m.work.active}</b>}
          </button>
        </div>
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
      {view.page ? (
        <ProjectView m={m} open={open} fail={fail} />
      ) : (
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
      )}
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
