import { useState } from 'react'
import { byStrictness } from '../../../desktop/bridge/project/bounds.mjs'
import { sections } from '../../../desktop/bridge/project/schema.mjs'
import { proofOf } from '../../../desktop/bridge/project/proof.mjs'
import { waitsFor } from '../../../desktop/bridge/project/rules.mjs'
import { treeOf } from '../../../desktop/bridge/project/tree.mjs'
import type { MapState } from '../../domain/useMap'
import { keyOf, type Entry, type Project, type Section } from '../../domain/work'
import { Outline } from '../todo/Outline'
import { Charter } from './Charter'
import { Chip, Line, nameOf, Person, wordFor } from './bits'

// Scoped is the project without the entries of other parts.
type Props = { m: MapState; project: Project; scoped: Project; now: number; words: string }

const matching = (words: string) => (entry: Entry) => !words || JSON.stringify(entry).toLowerCase().includes(words)

// Long boards and lists stay quick. The filter searches everything.
const MOST = 200

const columns = ['todo', 'doing', 'review', 'blocked', 'done']
function Board({ m, project, scoped, now, words }: Props) {
  const tasks = scoped.list('tasks').filter(matching(words))
  return (
    <div className="board">
      {columns.map((status) => {
        const own = tasks.filter((task) => task.status === status)
        // The last finished tasks matter most.
        const shown = status === 'done' ? own.toReversed() : own
        return (
          <section key={status} aria-label={wordFor(status)}>
            <h3>
              <Chip state={status} />
              <small>{own.length}</small>
            </h3>
            {shown.slice(0, MOST).map((task) => (
              <Task key={task.id} m={m} project={project} task={task} now={now} />
            ))}
            {shown.length > MOST && <small>{shown.length - MOST} more. Use the filter to find them.</small>}
          </section>
        )
      })}
    </div>
  )
}

function Task({ m, project, task }: { m: MapState; project: Project; task: Entry; now: number }) {
  const key = keyOf('tasks', task.id)
  const steps = task.steps ?? []
  const phase = project.get('roadmap', treeOf(project).phaseOf.get(task.id))
  const waits = task.status === 'todo' && waitsFor(project, task).length > 0
  const proof = task.status === 'done' && proofOf(project, task)
  return (
    <button
      className="task"
      aria-current={m.view.entry === key || undefined}
      data-fresh={m.work.changed.has(key) || undefined}
      onClick={() => m.openEntry('tasks', task.id, true)}
    >
      <b>{nameOf(task)}</b>
      <span>
        {phase && <small>{nameOf(phase)}</small>}
        {steps.length > 0 && (
          <small>
            {steps.filter((step) => step.done).length}/{steps.length} steps
          </small>
        )}
        {task.priority === 'high' && task.status !== 'done' && <Chip state="high" />}
        {waits && <Chip state="waiting" />}
        {proof === 'claimed' && <small title="Nothing shows that this task is really done">No evidence</small>}
        {proof === 'failed' && <Chip state="failed" />}
      </span>
      <Person project={project} id={task.agent} />
    </button>
  )
}

// Finished things sink, and the newest come first where time matters more than the order of the file.
const settled = ['done', 'fixed', 'closed', 'replaced', 'dropped', 'settled', 'accepted', 'declined']
const byTime: Section[] = [
  'requests',
  'issues',
  'evidence',
  'proposals',
  'decisions',
  'discussions',
  'notes',
  'memory',
  'sessions',
  'agents',
]
const timeOf = (entry: Entry) => Date.parse(entry.seen_at ?? entry.created_at ?? entry.updated_at ?? '') || 0

function List({ section, m, scoped, now, words }: Props & { section: Section }) {
  const [most, setMost] = useState(MOST)
  const entries = scoped.list(section).filter(matching(words))
  const sorted = byTime.includes(section)
    ? entries.toSorted((a, b) => timeOf(b) - timeOf(a))
    : section === 'rules'
      ? byStrictness(entries)
      : entries
  const [open, over] = [false, true].map((end) =>
    sorted.filter((entry) => settled.includes(entry.status!) === end)
  )
  const all = [...open, ...over]
  return (
    <div className="list">
      {section === 'rules' && !words && <Charter engine={m.work.file?.engine} />}
      {all.slice(0, most).map((entry) => (
        <Line key={entry.id} m={m} section={section} entry={entry} now={now} />
      ))}
      {all.length > most && <button onClick={() => setMost(most + MOST)}>Show more of {all.length}</button>}
      {!all.length && (
        <p className="none">
          {scoped.list(section).length
            ? 'Nothing matches this filter.'
            : 'Nothing recorded yet. ' + sections[section].about}
        </p>
      )}
    </div>
  )
}

export function Part(props: Props & { section: Section; listed: boolean }) {
  if (props.section === 'roadmap' && props.scoped.list('roadmap').length)
    return <Outline m={props.m} project={props.scoped} now={props.now} show="all" words={props.words} />
  if (props.section === 'tasks' && !props.listed && props.scoped.list('tasks').length) return <Board {...props} />
  return <List key={props.section} {...props} />
}
