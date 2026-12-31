import { useState } from 'react'
import { sections } from '../../../desktop/bridge/project/schema.mjs'
import {
  gatesAfter,
  proofOf,
  progressOf,
  stageState,
  stateOf as gateState,
  waitsFor,
} from '../../../desktop/bridge/project/rules.mjs'
import type { MapState } from '../../domain/useMap'
import { keyOf, type Entry, type Project, type Section } from '../../domain/work'
import { Bar, Chip, Line, nameOf, Person, wordFor } from './bits'

// Scoped is the project without the entries of other parts.
type Props = { m: MapState; project: Project; scoped: Project; now: number; matches: (entry: Entry) => boolean }

// Long boards and lists stay quick. The filter searches everything.
const MOST = 200

const columns = ['todo', 'doing', 'review', 'blocked', 'done']
function Board({ m, project, scoped, now, matches }: Props) {
  const tasks = scoped.list('tasks').filter(matches)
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
  const stage = project.get('roadmap', task.stage)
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
        {stage && <small>{nameOf(stage)}</small>}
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

function Roadmap({ m, project, scoped, now, matches }: Props) {
  const stages = project.list('roadmap')
  const tasks = scoped.list('tasks')
  const known = new Set(stages.map((stage) => stage.id))
  const rest = tasks.filter((task) => !known.has(task.stage ?? '') && matches(task))
  return (
    <div className="roadmap">
      {stages.map((stage, place) => {
        const own = tasks.filter((task) => task.stage === stage.id)
        const shown = matches(stage) ? own : own.filter(matches)
        const gates = gatesAfter(project, stage.id)
        if (!shown.length && !matches(stage)) return null
        const progress = progressOf(project, own)
        return (
          <section key={stage.id} data-state={stageState(project, stage.id)}>
            <button
              className="stage"
              aria-current={m.view.entry === keyOf('roadmap', stage.id) || undefined}
              data-fresh={m.work.changed.has(keyOf('roadmap', stage.id)) || undefined}
              onClick={() => m.openEntry('roadmap', stage.id, true)}
            >
              <i>{place + 1}</i>
              <span>
                <b>{nameOf(stage)}</b>
                {stage.title && stage.text && <small>{stage.text}</small>}
              </span>
              <Bar {...progress} />
              <small>
                {progress.done}/{progress.total}
              </small>
              <Chip state={stageState(project, stage.id)} />
            </button>
            {shown.slice(0, MOST).map((task) => (
              <Line key={task.id} m={m} section="tasks" entry={task} now={now} />
            ))}
            {gates.map((gate) => (
              <button key={gate.id} className="gate" onClick={() => m.openEntry('gates', gate.id, true)}>
                <span>Gate</span>
                {nameOf(gate)}
                <Chip state={gateState(project, gate, { stage: stage.id })} />
              </button>
            ))}
          </section>
        )
      })}
      {rest.length > 0 && (
        <section>
          <h3>Without a stage</h3>
          {rest.slice(0, MOST).map((task) => (
            <Line key={task.id} m={m} section="tasks" entry={task} now={now} />
          ))}
        </section>
      )}
    </div>
  )
}

// Finished things sink, and the newest come first where time matters more than the order of the file.
const settled = ['done', 'fixed', 'closed', 'replaced']
const byTime: Section[] = ['issues', 'evidence', 'decisions', 'memory', 'sessions', 'agents']
const timeOf = (entry: Entry) => Date.parse(entry.seen_at ?? entry.created_at ?? entry.updated_at ?? '') || 0

function List({ section, m, scoped, now, matches }: Props & { section: Section }) {
  const [most, setMost] = useState(MOST)
  const entries = scoped.list(section).filter(matches)
  const sorted = byTime.includes(section) ? entries.toSorted((a, b) => timeOf(b) - timeOf(a)) : entries
  const [open, over] = [false, true].map((end) =>
    sorted.filter((entry) => settled.includes(entry.status!) === end)
  )
  const all = [...open, ...over]
  return (
    <div className="list">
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
  if (props.section === 'roadmap' && props.scoped.list('roadmap').length) return <Roadmap {...props} />
  if (props.section === 'tasks' && !props.listed && props.scoped.list('tasks').length) return <Board {...props} />
  return <List key={props.section} {...props} />
}
