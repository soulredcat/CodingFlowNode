import { Check, Square, SquareCheck, X } from 'lucide-react'
import { sections } from '../../../desktop/bridge/project/schema.mjs'
import {
  gatesAfter,
  gatesOf,
  missingFor,
  proofOf,
  progressOf,
  stateOf as gateState,
  waitsFor,
} from '../../../desktop/bridge/project/rules.mjs'
import { proof } from '../../domain/model'
import type { MapState } from '../../domain/useMap'
import { ago, keyOf, namedBy, parts, splitKey, type Entry, type Project, type Section } from '../../domain/work'
import { Bar, Chip, EntryLink, icons, nameOf, NodeLink, stateOf, titles } from './bits'

type Props = { m: MapState; project: Project; now: number }
type PanelProps = Props & { scoped: Project }

const Block = ({ title, count, children }: { title: string; count?: number; children: React.ReactNode }) => (
  <section className="related">
    <div className="row">
      <h3>{title}</h3>
      {!!count && <small>{count}</small>}
    </div>
    {children}
  </section>
)

export function Details({ m, project, scoped, now }: PanelProps) {
  const [section, id] = splitKey(m.view.entry)
  const entry = section && project.get(section, id)
  return (
    <aside className="inspector">
      <div className="row">
        <h2>{entry ? 'Details' : 'Latest changes'}</h2>
        <button
          title={entry ? 'Close details' : 'Hide details'}
          onClick={() => (entry ? m.update({ entry: '' }, true) : m.showInspector(false))}
        >
          <X />
        </button>
      </div>
      {entry ? (
        <Whole key={m.view.entry} m={m} project={project} section={section} entry={entry} now={now} />
      ) : (
        <Latest m={m} project={project} scoped={scoped} now={now} />
      )}
    </aside>
  )
}

function Latest({ m, project, scoped, now }: PanelProps) {
  const all = parts
    .flatMap((section) => scoped.list(section).map((entry) => ({ section, entry })))
    .filter(({ section, entry }) => entry.updated_at && section !== 'agents')
    .sort((a, b) => Date.parse(b.entry.updated_at!) - Date.parse(a.entry.updated_at!))
  if (!all.length) return <p className="none">Changes by your agents show up here.</p>
  return (
    <div className="latest">
      {all.slice(0, 40).map(({ section, entry }) => {
        const Icon = icons[section]
        const by = project.get('agents', entry.agent ?? entry.by)
        return (
          <button
            key={keyOf(section, entry.id)}
            data-fresh={m.work.changed.has(keyOf(section, entry.id)) || undefined}
            onClick={() => m.openEntry(section, entry.id, true)}
          >
            <Icon />
            <span>
              {section === 'sessions' ? (entry.text ?? 'Started a session') : nameOf(entry)}
              <small>{[by && nameOf(by), ago(entry.updated_at, now)].filter(Boolean).join(' · ')}</small>
            </span>
          </button>
        )
      })}
    </div>
  )
}

const labels: Record<string, string> = {
  why: 'Why',
  next: 'Next',
  check: 'Check',
  ref: 'Reference',
  role: 'Role',
  criteria: 'Done when',
  steps: 'Steps',
  nodes: 'On the map',
  parent: 'Part of',
  needs: 'Needs',
  stage: 'Stage',
  goal: 'Goal',
  gate: 'Gate',
  agent: 'Agent',
  replaces: 'Replaces',
  tasks: 'Tasks',
}
// What the panel shows in its own way.
const apart = ['title', 'text', 'from', 'to']

function Whole({ m, project, section, entry, now }: Props & { section: Section; entry: Entry }) {
  const Icon = icons[section]
  const state = stateOf(m, project, section, entry, now)
  const fields = Object.entries(sections[section].fields).filter(([key]) => !apart.includes(key) && key in entry)
  const users = Map.groupBy(namedBy(project, section, entry.id), (user) => user.section)
  const by = project.get('agents', entry.by)
  const extra = [entry.kind, entry.severity ?? entry.priority].filter((word) => word && word !== 'normal')
  return (
    <>
      <div className="symbol">
        <small>
          <Icon />
          <span>{sections[section].one}</span>
          {section !== 'nodes' && entry.id}
        </small>
        <h2 className="title">{nameOf(entry)}</h2>
        <div className="chips">
          {state && <Chip state={state} />}
          {extra.map((word) => word !== state && <Chip key={word} state={word!} />)}
        </div>
        {entry.title && entry.text && <p className="prose">{entry.text}</p>}
      </div>
      {section === 'nodes' && <NodeLink m={m} id={entry.id} />}
      {section === 'tasks' && <TaskState m={m} project={project} task={entry} now={now} />}
      {section === 'roadmap' && <StageState m={m} project={project} stage={entry} now={now} />}
      {section === 'architecture' && <BoundaryState m={m} rule={entry} />}
      {fields.map(([key, kind]) => {
        const value = entry[key as keyof Entry]
        const title = labels[key]
        if (!title || Array.isArray(kind)) return null
        if (kind === 'steps')
          return (
            <Block key={key} title={title}>
              <ul className="steps">
                {(value as { text: string; done?: boolean }[]).map((step, place) => (
                  <li key={place}>
                    {step.done ? <SquareCheck className="mint" aria-label="Done" /> : <Square aria-label="Open" />}
                    {step.text}
                  </li>
                ))}
              </ul>
            </Block>
          )
        const values = [value].flat() as string[]
        if (kind === 'nodes')
          return (
            <Block key={key} title={title} count={values.length}>
              {values.map((id) => (
                <NodeLink key={id} m={m} id={id} />
              ))}
            </Block>
          )
        if (kind.startsWith('@')) {
          const part = kind.slice(1).replace('*', '') as Section
          return (
            <Block key={key} title={title}>
              {values.map((id) => {
                const other = project.get(part, id)
                return other ? (
                  <EntryLink key={id} m={m} section={part} entry={other} now={now} />
                ) : (
                  <p key={id} className="none">
                    {id} is not in the file
                  </p>
                )
              })}
            </Block>
          )
        }
        return (
          <Block key={key} title={title}>
            {['check', 'ref'].includes(key) ? <code>{values[0]}</code> : <p className="prose">{values[0]}</p>}
          </Block>
        )
      })}
      {!!entry.tags?.length && <p className="tags">{entry.tags.map((tag) => '#' + tag).join(' ')}</p>}
      {[...users].map(([part, list]) => (
        <Block key={part} title={part === section ? 'Named by' : titles[part]} count={list.length}>
          {list
            .slice(-20)
            .toReversed()
            .map((user) => (
              <EntryLink key={user.entry.id} m={m} section={part} entry={user.entry} now={now} />
            ))}
        </Block>
      ))}
      <p className="stamp">
        {[by && nameOf(by), entry.updated_at && 'updated ' + ago(entry.updated_at, now)]
          .filter(Boolean)
          .join(' · ')}
      </p>
    </>
  )
}

function TaskState({ m, project, task, now }: Props & { task: Entry }) {
  const gates = gatesOf(project, task)
  const waits = task.status === 'todo' ? waitsFor(project, task) : []
  const missing = task.status === 'doing' || task.status === 'review' ? missingFor(project, task) : []
  const proven = task.status === 'done' && proofOf(project, task)
  return (
    <>
      {waits.length > 0 && <Reasons title="Waits for" reasons={waits} />}
      {missing.length > 0 && <Reasons title="Before it is done" reasons={missing} />}
      {proven && (
        <p className="verdict" data-tone={proven === 'proven' ? 'mint' : proven === 'failed' ? 'rose' : 'amber'}>
          {proven === 'proven'
            ? 'Done, with passed evidence.'
            : proven === 'failed'
              ? 'Reported as done, but a check failed afterwards.'
              : 'Reported as done, without evidence.'}
        </p>
      )}
      {gates.length > 0 && (
        <Block title="Gates" count={gates.length}>
          {gates.map((gate) => (
            <button key={gate.id} className="entry-link" onClick={() => m.openEntry('gates', gate.id, true)}>
              <span>{nameOf(gate)}</span>
              <Chip state={gateState(project, gate, { task })} />
            </button>
          ))}
        </Block>
      )}
      {!!task.claimed_at && <p className="stamp">Claimed {ago(task.claimed_at, now)}</p>}
    </>
  )
}

function StageState({ m, project, stage }: Props & { stage: Entry }) {
  const progress = progressOf(
    project,
    project.list('tasks').filter((task) => task.stage === stage.id)
  )
  const gates = gatesAfter(project, stage.id).filter((gate) => !gate.stage)
  return (
    <>
      <div className="total">
        <Bar {...progress} />
        <small>
          {progress.done} of {progress.total} tasks done · {progress.proven} with passed evidence
        </small>
      </div>
      {gates.length > 0 && (
        <Block title="Gates of every stage">
          {gates.map((gate) => (
            <button key={gate.id} className="entry-link" onClick={() => m.openEntry('gates', gate.id, true)}>
              <span>{nameOf(gate)}</span>
              <Chip state={gateState(project, gate, { stage: stage.id })} />
            </button>
          ))}
        </Block>
      )}
    </>
  )
}

function BoundaryState({ m, rule }: { m: MapState; rule: Entry }) {
  const result = m.work.boundaries.get(rule.id)
  if (!rule.from || !rule.to) return null
  return (
    <>
      <Block title="Must not use">
        <NodeLink m={m} id={rule.from} />
        <p className="none">must not use</p>
        <NodeLink m={m} id={rule.to} />
      </Block>
      {result?.state === 'kept' && (
        <p className="verdict" data-tone="mint">
          <Check /> The map has no direct link across this boundary.
        </p>
      )}
      {result?.state === 'broken' && (
        <Block title="Links that cross it" count={result.links.length}>
          {result.links.slice(0, 20).map((link) => (
            <p key={link.id} className="crossing">
              {link.type} · {proof([link])} {link.label}
            </p>
          ))}
          <button className="entry-link" onClick={() => m.showBetween(rule.from!, rule.to!)}>
            <span>Show on the map</span>
          </button>
        </Block>
      )}
    </>
  )
}

const Reasons = ({ title, reasons }: { title: string; reasons: string[] }) => (
  <Block title={title}>
    <ul className="reasons">
      {reasons.map((reason) => (
        <li key={reason}>{reason}</li>
      ))}
    </ul>
  </Block>
)
