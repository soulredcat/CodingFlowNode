import { ChevronDown, ChevronRight, CornerDownRight, Folder, MessagesSquare, ShieldCheck } from 'lucide-react'
import { useMemo, useState } from 'react'
import { openAbout, reasonsFor } from '../../../desktop/bridge/project/reasons.mjs'
import { proofOf, stateOf as gateState } from '../../../desktop/bridge/project/proof.mjs'
import { gatesAfter } from '../../../desktop/bridge/project/rules.mjs'
import { plural } from '../../domain/model'
import type { MapState } from '../../domain/useMap'
import type { Project } from '../../domain/work'
import { Bar, Chip, icons, nameOf, Person, stateOf } from '../project/bits'
import { readable } from '../project/Direction'
import { numberOf, openAtFirst, progressIn, rowsOf, visible, type Row, type Show } from './rows'

const MOST = 300
// Further levels move in less, so that a deep plan still fits.
// Depth has no limit, but the names always keep enough space.
const indent = (depth: number) => `min(${Math.min(depth, 8) * 20 + Math.max(0, depth - 8) * 3}px, 24%)`

type Props = { m: MapState; project: Project; now: number; show: Show; words: string; all?: boolean }

// The plan as one list that opens as deep as it goes. all opens or closes everything.
export function Outline({ m, project, now, show, words, all }: Props) {
  const rows = useMemo(() => rowsOf(project), [project])
  // What was opened or closed by hand stays that way while the file changes.
  const [chosen, choose] = useState<ReadonlyMap<string, boolean>>(new Map())
  const [most, setMost] = useState(MOST)
  const first = useMemo(() => openAtFirst(project, rows), [project, rows])
  const filtered = show !== 'all' || !!words
  const isOpen = (row: Row) => chosen.get(row.key) ?? all ?? (filtered || first(row))
  const found = visible(rows, show, words, isOpen)
  if (!found.length)
    return (
      <p className="none">{rows.length ? 'Nothing matches this filter.' : 'No phases or tasks recorded yet.'}</p>
    )
  return (
    <>
      <div className="outline" role="list" aria-label="Phases and tasks">
        {found.slice(0, most).map((row) => (
          <Item
            key={row.key}
            {...{ m, project, now, row, rows }}
            open={isOpen(row)}
            toggle={() => choose(new Map(chosen).set(row.key, !isOpen(row)))}
          />
        ))}
      </div>
      {found.length > most && (
        <button className="bordered" onClick={() => setMost(most + MOST)}>
          Show more of {found.length}
        </button>
      )}
    </>
  )
}

type ItemProps = {
  m: MapState
  project: Project
  now: number
  row: Row
  rows: Row[]
  open: boolean
  toggle: () => void
}
function Item({ m, project, now, row, rows, open, toggle }: ItemProps) {
  const { entry, section, key } = row
  const name = entry ? nameOf(entry) : 'Without a phase'
  const holds = row.phases + row.tasks > 0
  const progress = holds ? progressIn(project, rows, row) : undefined
  const [reason, ...more] = entry ? reasonsFor(project, section, entry).map((text) => readable(project, text)) : []
  const talks = entry ? openAbout(project, section === 'tasks' ? 'tasks' : 'phase', entry.id).discussions : []
  const steps = entry?.steps ?? []
  const gates = section === 'roadmap' && entry ? gatesAfter(project, entry.id) : []
  const state = entry && stateOf(m, project, section, entry, now)
  const Icon =
    section === 'tasks'
      ? row.depth && rows[row.up].section === 'tasks'
        ? CornerDownRight
        : icons.tasks
      : entry
        ? icons.roadmap
        : Folder
  const inside = [
    row.phases && plural(row.phases, 'sub-phase'),
    row.tasks && plural(row.tasks, section === 'tasks' ? 'subtask' : 'task'),
    !holds && steps.length > 0 && `${steps.filter((step) => step.done).length}/${steps.length} steps`,
  ].filter(Boolean)
  return (
    <div
      role="listitem"
      className="item"
      data-level={row.depth + 1}
      aria-current={(!!entry && m.view.entry === key) || undefined}
      data-section={section}
      data-state={state}
      data-fresh={m.work.changed.has(key) || undefined}
      style={{ paddingLeft: indent(row.depth) }}
    >
      <button
        className="fold"
        aria-expanded={open}
        disabled={!holds}
        title={open ? 'Fold ' + name : 'Unfold ' + name}
        onClick={toggle}
      >
        {holds && (open ? <ChevronDown /> : <ChevronRight />)}
      </button>
      <button className="name" onClick={() => (entry ? m.openEntry(section, entry.id, true) : toggle())}>
        <i>{numberOf(rows, row)}</i>
        <Icon />
        <span>
          <b>{name}</b>
          {reason && (
            <small className="why" title={[reason, ...more].join('\n')}>
              {reason}
              {more.length > 0 && ` +${more.length}`}
            </small>
          )}
        </span>
      </button>
      {talks.length > 0 && (
        <button
          className="talk"
          title={'Open the discussion ' + nameOf(talks[0])}
          onClick={() => m.openEntry('discussions', talks[0].id, true)}
        >
          <MessagesSquare />
          {talks[0].messages?.length ?? 0}
        </button>
      )}
      {gates.map((gate) => {
        const state = gateState(project, gate, { phase: entry!.id })
        return (
          <button
            key={gate.id}
            className="talk"
            data-tone={state === 'passed' ? 'mint' : state === 'failed' ? 'rose' : 'amber'}
            title={`Gate: ${nameOf(gate)} (${state})`}
            onClick={() => m.openEntry('gates', gate.id, true)}
          >
            <ShieldCheck />
          </button>
        )
      })}
      <small className="inside">{inside.join(' · ')}</small>
      {progress && progress.total > 0 && (
        <span className="done">
          <Bar {...progress} />
          <small>
            {progress.done}/{progress.total}
          </small>
        </span>
      )}
      <Person project={project} id={entry?.agent} />
      {entry?.priority === 'high' && entry.status !== 'done' && <Chip state="high" />}
      {entry && section === 'tasks' && entry.status === 'done' && proofOf(project, entry) === 'failed' && (
        <Chip state="failed" />
      )}
      {state && <Chip state={state} />}
    </div>
  )
}
