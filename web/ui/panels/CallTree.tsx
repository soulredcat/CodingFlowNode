import { ArrowLeft, ChevronRight, GitFork, LocateFixed, Repeat2, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { locationOf, proof, type Relation, type SymbolNode } from '../../domain/model'
import { usePage, type MapState } from '../../domain/useMap'

type Step = { node: SymbolNode; via?: Relation }

function Trail({ steps, jump }: { steps: Step[]; jump: (index: number) => void }) {
  const active = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    active.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [steps])
  return (
    <nav aria-label="Call trail" className="call-trail">
      {steps.map(({ node, via }, index) => {
        const here = index === steps.length - 1
        return (
          <button
            key={node.id}
            data-tone={node.type === 'external' ? 'amber' : here ? 'violet' : 'blue'}
            aria-current={here ? 'step' : undefined}
            ref={here ? active : undefined}
            onClick={() => jump(index)}
          >
            <span>{index + 1}</span>
            <div>
              <b>{node.label}</b>
              <small>{node.file ? locationOf(node) : node.id}</small>
              {via?.label && <small className="call-note">{via.label}</small>}
            </div>
          </button>
        )
      })}
    </nav>
  )
}

function CallDialog({ m, root, close }: { m: MapState; root: SymbolNode; close: () => void }) {
  const [steps, setSteps] = useState<Step[]>([{ node: root }])
  const { node, via } = steps[steps.length - 1]
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const { planned, exact } = m.view
  const detail = usePage(m.source, { op: 'detail', id: node.id, planned })
  const page = usePage(m.source, {
    op: 'neighbors',
    direction: 'out',
    kinds: m.flow,
    id: node.id,
    planned,
    exact,
  })
  const current = detail.data.nodes[0] ?? node
  const visited = new Map(steps.map((s, i) => [s.node.id, i]))
  const incomplete = m.flow.some((kind) => m.meta.coverage[kind] !== 'full') || !!m.meta.droppedEdges
  const jump = (i: number) => setSteps(steps.slice(0, i + 1))
  useEffect(() => {
    const element = dialog.current!
    element.showModal()
    return () => element.close()
  }, [])
  useEffect(() => {
    heading.current?.focus({ preventScroll: true })
    if (heading.current?.parentElement) heading.current.parentElement.scrollTop = 0
  }, [node.id])
  const { nodes, edges, more } = page.data
  const sites = nodes.map((child, i) => ({
    child,
    edge: edges[i],
    line: Number(edges[i].label?.match(/\bline (\d+)\b/i)?.[1]),
  }))
  if (sites.every((site) => Number.isSafeInteger(site.line))) sites.sort((a, b) => a.line - b.line)
  return (
    <dialog
      ref={dialog}
      aria-labelledby="call-title"
      className="dialog call-browser"
      onClose={close}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <div className="call-head">
        <GitFork />
        <h2 id="call-title">Call tree</h2>
        <small>Step {steps.length}</small>
        <button title="Back one call" disabled={steps.length < 2} onClick={() => jump(steps.length - 2)}>
          <ArrowLeft />
        </button>
        <button title="Close call tree" onClick={() => dialog.current?.close()}>
          <X />
        </button>
      </div>
      <div className="call-layout">
        <Trail steps={steps} jump={jump} />
        <section className="call-detail" aria-label="Current call">
          <h2 tabIndex={-1} ref={heading}>
            {current.label}
          </h2>
          <small className="call-id">{current.id}</small>
          {current.file && <small>Defined at {locationOf(current)}</small>}
          {via && (
            <small className="call-note">
              {proof([via])} from {steps.at(-2)?.node.label}
              {via.label && ' · ' + via.label}
            </small>
          )}
          {detail.error && <p role="alert">{detail.error}</p>}
          {current.summary && <p>{current.summary}</p>}
          {current.signature && <code>{current.signature}</code>}
          <h3>
            Direct calls{' '}
            {nodes.length > 0 && (
              <small>
                {nodes.length}
                {more ? '+' : ''}
              </small>
            )}
          </h3>
          <small>
            {incomplete ? 'Partial coverage' : 'Full coverage reported'} ·{' '}
            {exact ? 'Recorded only' : 'All evidence'} · {planned ? 'Includes planned' : 'Implemented only'}
          </small>
          {sites.map(({ child, edge }) => {
            const previous = visited.get(child.id)
            return (
              <button
                className="call-next"
                data-tone={previous !== undefined ? 'rose' : child.type === 'external' ? 'amber' : 'mint'}
                key={edge.id}
                onClick={() =>
                  previous === undefined ? setSteps([...steps, { node: child, via: edge }]) : jump(previous)
                }
              >
                <div>
                  <b>{child.label}</b>
                  <small>
                    {child.file ? locationOf(child) : child.type === 'external' ? 'External API' : child.id}
                  </small>
                  <small className="call-note">
                    {edge.label && edge.label + ' · '}
                    {proof([edge])}
                    {previous !== undefined && ' · Cycle to step ' + (previous + 1)}
                  </small>
                </div>
                {previous !== undefined ? <Repeat2 /> : <ChevronRight />}
              </button>
            )
          })}
          {page.busy && <p role="status">Loading calls…</p>}
          {page.error && <p role="alert">{page.error}</p>}
          {more && (
            <button className="bordered" disabled={page.busy} onClick={page.more}>
              Load more calls
            </button>
          )}
          {!page.busy && !page.error && !nodes.length && !more && (
            <p className="call-end" role="status">
              {current.type === 'external'
                ? 'External API boundary. Further internals are outside this map.'
                : incomplete || exact || (!planned && !!m.meta.planned)
                  ? 'No further calls recorded in this scope. Other calls may exist.'
                  : 'End of this branch in the map.'}
            </p>
          )}
        </section>
      </div>
      <div className="call-foot">
        <small>Static links. Branches may run under different conditions.</small>
        <button
          className="primary"
          onClick={() => {
            close()
            m.focus(node.id)
          }}
        >
          <LocateFixed />
          Focus on map
        </button>
      </div>
    </dialog>
  )
}

export function CallTree({ m, node }: { m: MapState; node: SymbolNode }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button className="open-calls" onClick={() => setOpen(true)}>
        <GitFork />
        Call tree
      </button>
      {open && <CallDialog m={m} root={node} close={() => setOpen(false)} />}
    </>
  )
}
