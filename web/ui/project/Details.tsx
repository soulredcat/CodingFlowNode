import { Check, Square, SquareCheck, X } from 'lucide-react'
import { sections } from '../../../desktop/bridge/project/schema.mjs'
import { gatesAfter, gatesOf, phaseProgress } from '../../../desktop/bridge/project/rules.mjs'
import { stateOf as gateState } from '../../../desktop/bridge/project/proof.mjs'
import { openAbout, reasonsFor } from '../../../desktop/bridge/project/reasons.mjs'
import { proof } from '../../domain/model'
import type { MapState } from '../../domain/useMap'
import { ago, keyOf, namedBy, parts, splitKey, type Entry, type Project, type Section } from '../../domain/work'
import { RuleMeaning } from './Charter'
import { Rating } from '../ratings/Rating'
import { Named } from './Direction'
import { Thread } from './Thread'
import { EvidenceSource, GateProof, isOwner, Proposal, TaskProof, Unsealed } from './Trust'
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
  // Repositories come along with each rating, three at a time, and would hide everything else.
  const all = parts
    .filter((section) => !['agents', 'references', 'commits'].includes(section))
    .flatMap((section) => scoped.list(section).map((entry) => ({ section, entry })))
    .filter(({ entry }) => entry.updated_at)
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

const inner: Partial<Record<Section, string>> = { tasks: 'Subtasks', roadmap: 'Sub-phases', goals: 'Sub-goals' }
const labels: Record<string, string> = {
  why: 'Why',
  cause: 'Cause',
  fix: 'What fixed it',
  answer: 'Answer',
  next: 'Next',
  check: 'Check',
  ref: 'Reference',
  role: 'Role',
  criteria: 'Done when',
  steps: 'Steps',
  nodes: 'On the map',
  parent: 'Part of',
  needs: 'Needs',
  phase: 'Phase',
  goal: 'Goal',
  gate: 'Gate',
  agent: 'Agent',
  replaces: 'Replaces',
  tasks: 'Tasks',
  issues: 'Issues',
  technology: 'Technology',
  references: 'Compared with',
  commit: 'Commit',
  link: 'Repository',
  version: 'Version',
  stars: 'Stars',
}
// What the panel shows in its own way.
const apart = ['title', 'text', 'from', 'to', 'reason', 'outcome', 'messages']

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
      <Unsealed section={section} entry={entry} />
      {section === 'evidence' && <EvidenceSource project={project} entry={entry} />}
      {section === 'gates' && <GateProof entry={entry} />}
      {section === 'rules' && <RuleMeaning entry={entry} />}
      {section === 'proposals' && <Proposal m={m} project={project} entry={entry} now={now} />}
      {section === 'ratings' && <Rating project={project} rating={entry} now={now} />}
      {section === 'nodes' && <NodeLink m={m} id={entry.id} />}
      {section === 'tasks' && <TaskState m={m} project={project} task={entry} now={now} />}
      {section === 'roadmap' && <PhaseState m={m} project={project} phase={entry} now={now} />}
      {section === 'discussions' && <Thread project={project} entry={entry} now={now} />}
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
            {['check', 'ref', 'commit', 'link', 'version'].includes(key) ? (
              <code>{values[0]}</code>
            ) : (
              <p className="prose">{values[0]}</p>
            )}
          </Block>
        )
      })}
      {!!entry.tags?.length && <p className="tags">{entry.tags.map((tag) => '#' + tag).join(' ')}</p>}
      {[...users].map(([part, list]) => (
        <Block
          key={part}
          title={part === section ? (inner[part] ?? 'Named by') : titles[part]}
          count={list.length}
        >
          {list
            .slice(-20)
            .toReversed()
            .map((user) => (
              <EntryLink key={user.entry.id} m={m} section={part} entry={user.entry} now={now} />
            ))}
        </Block>
      ))}
      <p className="stamp">
        {[
          by ? nameOf(by) : isOwner(entry.by) && 'Owner',
          entry.updated_at && 'updated ' + ago(entry.updated_at, now),
        ]
          .filter(Boolean)
          .join(' · ')}
      </p>
    </>
  )
}

function TaskState({ m, project, task, now }: Props & { task: Entry }) {
  const gates = gatesOf(project, task)
  return (
    <>
      <Open m={m} project={project} section="tasks" entry={task} now={now} />
      <TaskProof m={m} project={project} entry={task} now={now} />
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

function PhaseState({ m, project, phase, now }: Props & { phase: Entry }) {
  const progress = phaseProgress(project, phase.id)
  const gates = gatesAfter(project, phase.id).filter((gate) => !gate.phase)
  return (
    <>
      <div className="total">
        <Bar {...progress} />
        <small>
          {progress.done} of {progress.total} tasks done · {progress.proven} with passed evidence
        </small>
      </div>
      <Open m={m} project={project} section="roadmap" entry={phase} now={now} />
      {gates.length > 0 && (
        <Block title="Gates of every outermost phase">
          {gates.map((gate) => (
            <button key={gate.id} className="entry-link" onClick={() => m.openEntry('gates', gate.id, true)}>
              <span>{nameOf(gate)}</span>
              <Chip state={gateState(project, gate, { phase: phase.id })} />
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

// Why a phase or a task is not finished, and what agents say about it.
function Open({ m, project, section, entry, now }: Props & { section: 'tasks' | 'roadmap'; entry: Entry }) {
  const reasons = reasonsFor(project, section, entry)
  const { discussions } = openAbout(project, section === 'tasks' ? 'tasks' : 'phase', entry.id)
  if (!reasons.length) return null
  return (
    <>
      <Block title="Not finished, because">
        <ul className="reasons">
          {reasons.map((reason) => (
            <li key={reason}>
              <span>
                <Named m={m} project={project} text={reason} />
              </span>
            </li>
          ))}
        </ul>
      </Block>
      {discussions.map((talk) => (
        <Block key={talk.id} title="Discussion">
          <EntryLink m={m} section="discussions" entry={talk} now={now} />
          <Thread project={project} entry={talk} now={now} />
        </Block>
      ))}
    </>
  )
}
