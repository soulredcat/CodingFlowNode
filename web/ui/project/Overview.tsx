import { ArrowRight, TriangleAlert } from 'lucide-react'
import { gapsOf } from '../../../desktop/bridge/project/direction.mjs'
import {
  presenceOf,
  problemsOf,
  progressOf,
  readyTasks,
  phaseState,
} from '../../../desktop/bridge/project/rules.mjs'
import { tasksOf, treeOf } from '../../../desktop/bridge/project/tree.mjs'
import type { MapState } from '../../domain/useMap'
import { plural } from '../../domain/model'
import { ago, keyOf, type Page, type Project, type Section } from '../../domain/work'
import { Bar, Chip, Line, nameOf } from './bits'
import { Direction, Gaps } from './Direction'
import { Effect } from './Effect'

function Panel({
  title,
  count,
  page,
  m,
  children,
}: {
  title: string
  count?: number
  page?: Page
  m: MapState
  children: React.ReactNode
}) {
  return (
    <section className="panel">
      <div className="row">
        <h3>
          {title}
          {!!count && <small>{count}</small>}
        </h3>
        {page && (
          <button onClick={() => m.update({ page })}>
            See all
            <ArrowRight />
          </button>
        )}
      </div>
      {children}
    </section>
  )
}

type Props = { m: MapState; project: Project; scoped: Project; now: number }

// How far each part of the map is, such as the apps of one repository.
function Parts({ m, project }: { m: MapState; project: Project }) {
  const { parts, within } = m.work
  const rows = parts.map(({ id, label }) => {
    const own = (section: Section) => project.list(section).filter((entry) => within(id, section, entry))
    const tasks = own('tasks')
    const doing = tasks.filter((task) => task.status === 'doing')
    const agents = new Set(doing.map((task) => task.agent && nameOf(project.get('agents', task.agent)!)))
    const issues = own('issues').filter((issue) => issue.status === 'open').length
    return { id, label, progress: progressOf(project, tasks), agents: [...agents].filter(Boolean), issues }
  })
  return (
    <Panel m={m} title="Parts" count={parts.length}>
      {rows.map(({ id, label, progress, agents, issues }) => (
        <button key={id} className="part" onClick={() => m.update({ part: id, entry: '' })}>
          <b title={id}>{label}</b>
          <Bar {...progress} />
          <small>{progress.total ? progress.done + '/' + progress.total : 'No tasks'}</small>
          <span>
            {agents.length > 0 && <small className="person">{agents.join(', ')}</small>}
            {issues > 0 && <small>{plural(issues, 'open issue')}</small>}
          </span>
        </button>
      ))}
    </Panel>
  )
}

export function Overview({ m, project, scoped, now }: Props) {
  const gaps = scoped === project ? gapsOf(project).length : 0
  const { phases: outline } = treeOf(project)
  const phases = outline.order.filter((phase) => !outline.places.get(phase.id)!.depth)
  const shown = new Set(scoped.list('tasks').map((task) => task.id))
  const doing = scoped.list('tasks').filter((task) => task.status === 'doing')
  const own = (section: Section, id: string) => scoped.list(section).some((entry) => entry.id === id)
  const ready = readyTasks(project).filter((task) => own('tasks', task.id))
  const problems = problemsOf(project, now).filter(({ section, id }) => own(section, id))
  const broken = scoped.list('architecture').filter((rule) => m.work.boundaries.get(rule.id)?.state === 'broken')
  const here = project.list('agents').filter((agent) => presenceOf(agent, now) !== 'left')
  const left = project
    .list('sessions')
    .filter((session) => session.text)
    .toReversed()
  return (
    <div className="overview">
      <Direction m={m} project={project} scoped={scoped} now={now} />
      {phases.length > 0 && (
        <ol className="phases">
          {phases.map((phase) => {
            const tasks = tasksOf(project, phase.id).filter((task) => shown.has(task.id))
            const state = phaseState(project, phase.id)
            return (
              <li key={phase.id} data-state={state}>
                <button
                  aria-current={m.view.entry === keyOf('roadmap', phase.id) || undefined}
                  onClick={() => m.openEntry('roadmap', phase.id, true)}
                >
                  <b>{nameOf(phase)}</b>
                  <Bar {...progressOf(project, tasks)} />
                  <Chip state={state} />
                </button>
              </li>
            )
          })}
        </ol>
      )}
      {scoped === project && m.work.parts.length > 1 && <Parts m={m} project={project} />}
      <div className="columns">
        {gaps > 0 && (
          <Panel m={m} title="Unclear direction" count={gaps}>
            <Gaps m={m} project={project} now={now} />
            {gaps > 8 && <p className="none">{gaps - 8} more</p>}
          </Panel>
        )}
        <Panel m={m} title="In progress" count={doing.length} page="tasks">
          {doing.map((task) => (
            <Line key={task.id} m={m} section="tasks" entry={task} now={now} plain />
          ))}
          {!doing.length && <p className="none">Nobody has claimed a task.</p>}
        </Panel>
        <Panel m={m} title="Ready to start" count={ready.length} page="tasks">
          {ready.slice(0, 6).map((task) => (
            <Line key={task.id} m={m} section="tasks" entry={task} now={now} plain />
          ))}
          {!ready.length && <p className="none">No task can start right now.</p>}
        </Panel>
        <Panel m={m} title="Needs attention" count={problems.length + broken.length}>
          {broken.map((rule) => (
            <Line
              key={rule.id}
              m={m}
              section="architecture"
              entry={rule}
              now={now}
              note="The map has links that cross this boundary"
            />
          ))}
          {problems.slice(0, 8).map(({ section, id, text }) => (
            <Line
              key={section + id + text}
              m={m}
              section={section}
              entry={project.get(section, id)!}
              now={now}
              note={text}
              plain
            />
          ))}
          {problems.length > 8 && (
            <p className="none">
              <TriangleAlert /> {problems.length - 8} more
            </p>
          )}
          {!problems.length && !broken.length && <p className="none">Nothing is stuck.</p>}
        </Panel>
        <Panel m={m} title="Agents" count={here.length} page="agents">
          {here.map((agent) => (
            <Line key={agent.id} m={m} section="agents" entry={agent} now={now} />
          ))}
          {!here.length && <p className="none">No agent is connected.</p>}
        </Panel>
      </div>
      {scoped === project && project.list('sessions').length > 0 && (
        <Panel m={m} title="Measured results">
          <Effect m={m} project={project} now={now} />
        </Panel>
      )}
      {left.length > 0 && (
        <Panel m={m} title="Last sessions" page="sessions">
          {left.slice(0, 3).map((session) => (
            <button
              key={session.id}
              className="handover"
              data-fresh={m.work.changed.has(keyOf('sessions', session.id)) || undefined}
              onClick={() => m.openEntry('sessions', session.id, true)}
            >
              <small>
                {nameOf(session)} · {ago(session.ended_at ?? session.updated_at, now)}
              </small>
              <p>{session.text}</p>
              {session.next && (
                <p>
                  <b>Next:</b> {session.next}
                </p>
              )}
            </button>
          ))}
        </Panel>
      )}
    </div>
  )
}
