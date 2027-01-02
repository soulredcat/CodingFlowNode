import {
  Ban,
  BookOpen,
  Bot,
  Boxes,
  Brain,
  Bug,
  Flag,
  FilePen,
  FlaskConical,
  FolderGit2,
  Gavel,
  GitCommitHorizontal,
  History,
  Info,
  Landmark,
  ListChecks,
  Map as Route,
  MessageSquareQuote,
  MessagesSquare,
  NotebookPen,
  ShieldCheck,
  Star,
  User,
  type LucideIcon,
} from 'lucide-react'
import { trustOf } from '../../../desktop/bridge/project/proof.mjs'
import { nameOf, OWNER } from '../../../desktop/bridge/project/schema.mjs'
import { rateOf } from '../../../desktop/bridge/ratings/score.mjs'
import { standingOf } from '../../../desktop/bridge/ratings/standing.mjs'
import { presenceOf, phaseState } from '../../../desktop/bridge/project/rules.mjs'
import type { MapState } from '../../domain/useMap'
import { ago, keyOf, type Entry, type Project, type Section } from '../../domain/work'

export const icons: Record<Section, LucideIcon> = {
  goals: Flag,
  limits: Ban,
  requests: MessageSquareQuote,
  roadmap: Route,
  tasks: ListChecks,
  issues: Bug,
  gates: ShieldCheck,
  evidence: FlaskConical,
  rules: Gavel,
  architecture: Landmark,
  nodes: Boxes,
  ratings: Star,
  references: FolderGit2,
  commits: GitCommitHorizontal,
  proposals: FilePen,
  decisions: BookOpen,
  discussions: MessagesSquare,
  notes: NotebookPen,
  memory: Brain,
  info: Info,
  agents: Bot,
  sessions: History,
}
export const titles: Record<Section, string> = {
  goals: 'Goals',
  limits: 'Limits',
  requests: 'Requests',
  roadmap: 'Roadmap',
  tasks: 'Tasks',
  issues: 'Issues',
  gates: 'Gates',
  evidence: 'Evidence',
  rules: 'Rules',
  architecture: 'Architecture',
  nodes: 'Nodes',
  ratings: 'Ratings',
  references: 'References',
  commits: 'Commits',
  proposals: 'Proposals',
  decisions: 'Decisions',
  discussions: 'Discussions',
  notes: 'Notes',
  memory: 'Memory',
  info: 'Project info',
  agents: 'Agents',
  sessions: 'Sessions',
}

export { nameOf }
// Where a result comes from, from the weakest source to the strongest.
export const sources = {
  unknown: {
    short: 'Unknown source',
    long: 'Nobody knows where this comes from, so it does not count as passed.',
  },
  reported: { short: 'Said by its own agent', long: 'The agent that did the work says this itself.' },
  other: { short: 'Seen by another agent', long: 'An agent that did not do the work checked this.' },
  run: {
    short: 'Command was run',
    long: 'The tool ran the command of the gate itself and wrote down how it ended.',
  },
  owner: { short: 'Confirmed by the owner', long: 'The owner says so.' },
}
const tones: Record<string, string> = {
  'To do': 'slate',
  'In progress': 'blue',
  'In review': 'violet',
  Blocked: 'rose',
  Done: 'mint',
  Open: 'amber',
  Fixed: 'mint',
  Passed: 'mint',
  Failed: 'rose',
  Must: 'violet',
  Allowed: 'mint',
  'Ask first': 'amber',
  Never: 'rose',
  High: 'amber',
  Waiting: 'amber',
  Accepted: 'mint',
  Proposed: 'amber',
  Active: 'mint',
  Quiet: 'amber',
  Kept: 'mint',
  Broken: 'rose',
  'Out of date': 'amber',
  'Gate closed': 'amber',
  'Did not work': 'rose',
  Settled: 'mint',
  Proposal: 'violet',
  Objection: 'rose',
  Agreement: 'mint',
  Finding: 'blue',
  Declined: 'rose',
  'Not reviewed': 'amber',
  Disputed: 'rose',
  'Does not count': 'rose',
}
const words: Record<string, string> = {
  todo: 'To do',
  doing: 'In progress',
  review: 'In review',
  gate: 'Gate closed',
  outdated: 'Out of date',
  debt: 'Technical debt',
  missing: 'Not on the map',
  unknown: 'Not checked',
  tried: 'Did not work',
  may: 'Allowed',
  ask: 'Ask first',
  unreviewed: 'Not reviewed',
  invalid: 'Does not count',
}
export const wordFor = (state: string) => words[state] ?? state[0].toUpperCase() + state.slice(1)

export function Chip({ state }: { state: string }) {
  const word = wordFor(state)
  return (
    <span className="chip" data-tone={tones[word] ?? 'slate'}>
      {word}
    </span>
  )
}

// The one word that says how an entry stands.
export function stateOf(m: MapState, project: Project, section: Section, entry: Entry, now: number) {
  switch (section) {
    case 'roadmap':
      return phaseState(project, entry.id)
    case 'agents':
      return presenceOf(entry, now)
    case 'sessions':
      return entry.ended_at ? 'ended' : 'open'
    case 'evidence':
      return entry.result
    case 'rules':
      return entry.level
    case 'info':
      return entry.kind
    case 'notes':
      return entry.kind === 'note' ? undefined : entry.kind
    case 'gates':
      return entry.applies === 'phase' ? 'for a phase' : 'for a task'
    case 'architecture':
      return entry.from && entry.to ? (m.work.boundaries.get(entry.id)?.state ?? 'unknown') : undefined
    case 'ratings': {
      const standing = standingOf(project, entry, now)
      return standing === 'active' ? rateOf(project, entry).score?.rate.toFixed(1) : standing
    }
    case 'nodes':
      return m.work.symbols.get(entry.id)?.missing ? 'missing' : undefined
    default:
      return entry.status
  }
}

export function Bar({ total, done, proven }: { total: number; done: number; proven: number }) {
  const width = (count: number) => (total ? (100 * count) / total : 0) + '%'
  return (
    <div
      className="bar"
      role="img"
      aria-label={`${done} of ${total} tasks done, ${proven} with evidence`}
      title={`${done} of ${total} done · ${proven} with passed evidence`}
    >
      <span style={{ width: width(proven) }} />
      <span className="claimed" style={{ width: width(done - proven) }} />
    </div>
  )
}

export function Person({ project, id }: { project: Project; id?: string }) {
  if (!id) return null
  const agent = project.get('agents', id)
  return (
    <span className="person">
      {id === OWNER ? <User /> : <Bot />}
      {agent ? nameOf(agent) : id === OWNER ? 'Owner' : id}
    </span>
  )
}

// A symbol of the map. It opens there when the map has it.
export function NodeLink({ m, id }: { m: MapState; id: string }) {
  const found = m.work.symbols.get(id)
  return (
    <button
      className="node-link"
      disabled={!found || found.missing}
      title={found?.missing ? id + ' is not on the map' : id}
      onClick={() => m.open(id)}
    >
      <Boxes />
      <span>{found?.label ?? id}</span>
      {found?.missing && <small>Not on the map</small>}
    </button>
  )
}

type LinkProps = { m: MapState; section: Section; entry: Entry; now: number; leave?: boolean }
export function EntryLink({ m, section, entry, now, leave = false }: LinkProps) {
  const Icon = icons[section]
  const state = stateOf(m, m.work.project!, section, entry, now)
  return (
    <button className="entry-link" onClick={() => m.openEntry(section, entry.id, !leave)}>
      <Icon />
      <span>{nameOf(entry)}</span>
      {state && <Chip state={state} />}
    </button>
  )
}

// One line of a list. The whole line selects the entry.
export function Line({
  m,
  section,
  entry,
  now,
  note,
  plain = false,
}: {
  m: MapState
  section: Section
  entry: Entry
  now: number
  note?: string
  // The heading above already says how these entries stand.
  plain?: boolean
}) {
  const project = m.work.project!
  const key = keyOf(section, entry.id)
  const state = !plain && stateOf(m, project, section, entry, now)
  const Icon = icons[section]
  const count = entry.nodes?.length ?? 0
  const about =
    note ?? (section === 'evidence' ? sources[trustOf(project, entry)].short : entry.title && entry.text)
  return (
    <button
      className="line"
      aria-current={m.view.entry === key || undefined}
      data-fresh={m.work.changed.has(key) || undefined}
      onClick={() => m.openEntry(section, entry.id, true)}
    >
      <Icon />
      <span>
        <b>{nameOf(entry)}</b>
        {about && <small>{about}</small>}
      </span>
      {count > 0 && (
        <small className="count" title={count + (count === 1 ? ' symbol' : ' symbols') + ' on the map'}>
          <Boxes />
          {count}
        </small>
      )}
      <Person project={project} id={entry.agent} />
      {entry.priority === 'high' && entry.status !== 'done' && <Chip state="high" />}
      {state && <Chip state={state} />}
      <small className="when">{ago(entry.seen_at ?? entry.updated_at ?? entry.created_at, now)}</small>
    </button>
  )
}
