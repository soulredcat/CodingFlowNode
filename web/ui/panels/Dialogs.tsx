import { useEffect, useRef, useState } from 'react'
import { Search, ArrowRight, FolderOpen, FileX2, X, Check, Scale } from 'lucide-react'
import { usePage, type MapState } from '../../domain/useMap'
import { locationOf, plural } from '../../domain/model'
import { Licenses } from '../shell/Licenses'
import { Kind } from './Tree'

// The part of a name that matches the search.
function Marked({ text, term }: { text: string; term: string }) {
  const at = term ? text.toLowerCase().indexOf(term.toLowerCase()) : -1
  if (at < 0) return text
  return (
    <>
      {text.slice(0, at)}
      <mark>{text.slice(at, at + term.length)}</mark>
      {text.slice(at + term.length)}
    </>
  )
}

function SearchPanel({ m }: { m: MapState }) {
  const [text, setText] = useState('')
  const [term, setTerm] = useState('')
  const [cursor, setCursor] = useState(0)
  const tracing = m.overlay === 'trace'
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const timer = setTimeout(() => {
      setTerm(text)
      setCursor(0)
    }, 120)
    return () => clearTimeout(timer)
  }, [text])
  const commands = [
    {
      label: 'Switch to ' + (m.view.table ? 'map' : 'table'),
      run: () => m.update({ page: '', table: !m.view.table }),
    },
    { label: 'Full map', run: () => m.showFull() },
    { label: 'Project overview', run: () => m.showProject() },
    ...(m.view.id
      ? [
          { label: 'Trace path', run: () => m.setOverlay('trace') },
          { label: 'Potential impact', run: () => m.impact(m.view.id) },
        ]
      : []),
    { label: 'Filter relationships', run: () => m.setOverlay('filters') },
    {
      label: 'Toggle structure',
      run: () => {
        m.showTree(!m.tree)
        m.setOverlay('')
      },
    },
    { label: 'Toggle planned symbols', run: m.changeScope },
  ].filter((c) => c.label.toLowerCase().includes(text.slice(1).trim().toLowerCase()))
  const command = !tracing && text.startsWith('>')
  const page = usePage(
    m.source,
    !command && term === text ? { op: 'search', text: term, planned: m.view.planned } : undefined
  )
  function choose(id: string) {
    if (tracing) m.trace(id)
    else m.open(id)
  }
  const count = command ? commands.length : page.data.nodes.length
  function keys(e: React.KeyboardEvent) {
    if (e.key === 'Enter') {
      e.preventDefault()
      if (command) commands[cursor]?.run()
      else if (text === term && page.data.nodes[cursor]) choose(page.data.nodes[cursor].id)
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const next = Math.max(0, Math.min(count - 1, cursor + (e.key === 'ArrowDown' ? 1 : -1)))
      setCursor(next)
      list.current?.children[next]?.scrollIntoView({ block: 'nearest' })
    }
  }
  return (
    <>
      {tracing && (
        <h3>
          Trace from {m.symbol?.label} <ArrowRight />
        </h3>
      )}
      <div className="query">
        <Search />
        <input
          autoFocus
          placeholder={tracing ? 'Find destination' : 'Search symbols or type > for commands'}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={keys}
        />
        <kbd>Esc</kbd>
      </div>
      <div ref={list} className="matches">
        {command
          ? commands.map((c, i) => (
              <button className={cursor === i ? 'chosen' : ''} key={c.label} onClick={c.run}>
                {c.label}
              </button>
            ))
          : page.data.nodes.map((n, i) => (
              <button className={cursor === i ? 'chosen' : ''} key={n.id} onClick={() => choose(n.id)}>
                <Kind node={n} />
                <div>
                  <b>
                    <Marked text={n.label} term={term.trim()} />
                  </b>
                  <small>
                    <Marked text={locationOf(n)} term={term.trim()} /> {n.planned ? '· Planned' : ''}
                  </small>
                </div>
                <ArrowRight />
              </button>
            ))}
        {page.data.more && (
          <button disabled={page.busy} onClick={page.more}>
            Show more results
          </button>
        )}
        {!count && <p>{page.busy || text !== term ? 'Searching…' : page.error || 'No matches in this scope.'}</p>}
      </div>
    </>
  )
}

function Filters({ m }: { m: MapState }) {
  const { view, meta } = m
  const [kinds, setKinds] = useState(view.kinds)
  const [exact, setExact] = useState(view.exact)
  return (
    <>
      <h2>Relationship filters</h2>
      <p>Select types to follow. Leave them clear to include all types.</p>
      <div className="filters">
        {meta.kinds.map((k) => (
          <label key={k}>
            <input
              type="checkbox"
              checked={kinds.includes(k)}
              onChange={() => setKinds(kinds.includes(k) ? kinds.filter((x) => x !== k) : [...kinds, k])}
            />
            {k}
            <small>{meta.coverage[k] === 'full' ? 'Full coverage' : 'Partial or unknown'}</small>
          </label>
        ))}
      </div>
      <label>
        <input type="checkbox" checked={exact} onChange={() => setExact(!exact)} />
        Recorded evidence only
      </label>
      <div className="row">
        <button
          onClick={() => {
            setKinds([])
            setExact(false)
          }}
        >
          Reset
        </button>
        <button
          className="primary"
          onClick={() =>
            m.update({
              kinds,
              exact,
              inspect: '',
              // The impact of a change spreads along everything that runs.
              ...(view.mode === 'impact' && [...kinds].sort().join() !== [...m.flow].sort().join()
                ? { mode: 'focus' }
                : {}),
            })
          }
        >
          <Check />
          Apply filters
        </button>
      </div>
    </>
  )
}
export function Dialogs({ m, open, close }: { m: MapState; open: () => void; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const box = dialog.current!
    box.showModal()
    box.querySelector('input')?.focus()
    return () => box.close()
  }, [m.overlay])
  const hide = () => m.setOverlay('')
  return (
    <dialog
      className="dialog"
      ref={dialog}
      onCancel={hide}
      onClick={(e) => {
        if (e.target === dialog.current) hide()
      }}
    >
      <div key={m.overlay}>
        {m.overlay === 'file' ? (
          <>
            <div className="row">
              <h2>{m.meta.project}</h2>
              <button onClick={hide} title="Close">
                <X />
              </button>
            </div>
            <p>
              {m.session.name} · {plural(m.meta.nodes, 'symbol')} · {plural(m.meta.edges, 'relationship')}
            </p>
            <p>
              {m.session.follows
                ? 'The map follows this file. New versions appear by themselves.'
                : 'This map does not follow its file. Open it again to see a new version.'}
            </p>
            <p>{m.meta.generated_at ? 'Generated ' + m.meta.generated_at : 'Generation time unknown'}</p>
            <p>
              {plural(m.meta.missingParents, 'missing parent')} ·{' '}
              {plural(m.meta.droppedEdges, 'skipped relationship')}
            </p>
            <button
              onClick={() => {
                hide()
                open()
              }}
            >
              <FolderOpen />
              Open another map
            </button>
            <button onClick={close}>
              <FileX2 />
              Close map
            </button>
            <button onClick={() => m.setOverlay('licenses')}>
              <Scale />
              Licenses
            </button>
          </>
        ) : m.overlay === 'licenses' ? (
          <>
            <div className="row">
              <h2>Licenses</h2>
              <button autoFocus onClick={hide} title="Close">
                <X />
              </button>
            </div>
            <Licenses />
          </>
        ) : m.overlay === 'filters' ? (
          <Filters m={m} />
        ) : (
          <SearchPanel m={m} />
        )}
      </div>
    </dialog>
  )
}
