import { ShieldAlert } from 'lucide-react'
import { OWNER } from '../../../desktop/bridge/project/schema.mjs'
import { isIntact, sealed } from '../../../desktop/bridge/project/seal.mjs'
import { proofFor, proofOf, trustOf } from '../../../desktop/bridge/project/proof.mjs'
import { doubtsOf } from '../../../desktop/bridge/project/rules.mjs'
import type { MapState } from '../../domain/useMap'
import type { Entry, Project, Section } from '../../domain/work'
import { Named } from './Direction'
import { EntryLink, sources, titles } from './bits'

type Props = { m: MapState; project: Project; entry: Entry; now: number }

const Verdict = ({ tone, children }: { tone: 'mint' | 'amber' | 'rose'; children: React.ReactNode }) => (
  <p className="verdict" data-tone={tone}>
    {children}
  </p>
)

// Whether the tools wrote an entry that only the owner may change.
export function Unsealed({ section, entry }: { section: Section; entry: Entry }) {
  if (!sealed.includes(section) || isIntact(section, entry)) return null
  return (
    <Verdict tone="rose">
      <ShieldAlert /> Changed by hand. The owner has to confirm it.
    </Verdict>
  )
}

export function EvidenceSource({ project, entry }: { project: Project; entry: Entry }) {
  const trust = trustOf(project, entry)
  return (
    <Verdict tone={trust === 'unknown' ? 'rose' : trust === 'reported' ? 'amber' : 'mint'}>
      {sources[trust].long}
    </Verdict>
  )
}

const passes = {
  unknown: '',
  reported: 'Passed evidence, also from the agent that did the work.',
  other: 'Passed evidence from another agent or the owner.',
  run: 'Its command, when cfn-mcp --check runs it and it ends well.',
  owner: 'The word of the owner, given with cfn-mcp --review.',
}
export const GateProof = ({ entry }: { entry: Entry }) => (
  <section className="related">
    <div className="row">
      <h3>Passes with</h3>
    </div>
    <p className="prose">{passes[proofFor(entry)]}</p>
  </section>
)

// A finished task is only as good as what shows it.
export function TaskProof({ m, project, entry }: Props) {
  if (entry.status !== 'done') return null
  const [doubt] = doubtsOf(project, entry)
  if (!doubt) return <Verdict tone="mint">Done, with passed evidence.</Verdict>
  return (
    <Verdict tone={proofOf(project, entry) === 'failed' ? 'rose' : 'amber'}>
      <span>
        Reported as done, but: <Named m={m} project={project} text={doubt} />
      </span>
    </Verdict>
  )
}

const said = (value: unknown) =>
  value === undefined || value === null ? 'nothing' : typeof value === 'string' ? value : JSON.stringify(value)

// What a proposal would change, with the present words next to the new ones.
export function Proposal({ m, project, entry, now }: Props) {
  const part = entry.part as Section
  const target = part in titles ? project.get(part, entry.entry) : undefined
  const before = entry.before && target ? project.get(part, entry.before) : undefined
  const fields = Object.entries(entry.change ?? {})
  const area = project.get('rules', entry.rule)
  return (
    <>
      <section className="related">
        <div className="row">
          <h3>
            {entry.rule
              ? 'Asks to work on'
              : entry.removes
                ? 'Would remove'
                : before && !fields.length
                  ? 'Would move'
                  : 'Would change'}
          </h3>
        </div>
        {target ? (
          <EntryLink m={m} section={part} entry={target} now={now} />
        ) : (
          <p className="none">{entry.entry} is not in the file</p>
        )}
        {fields.map(([key, value]) => (
          <dl key={key} className="change">
            <dt>{key}</dt>
            {entry.status === 'open' && <dd>{said(target?.[key as keyof Entry])}</dd>}
            <dd>{said(value)}</dd>
          </dl>
        ))}
        {area && (
          <>
            <p className="none">in the area of</p>
            <EntryLink m={m} section="rules" entry={area} now={now} />
          </>
        )}
        {before && (
          <>
            <p className="none">to the place before</p>
            <EntryLink m={m} section={part} entry={before} now={now} />
          </>
        )}
      </section>
      {entry.status === 'open' && (
        <Verdict tone="amber">Waits for the owner, who decides in a terminal with cfn-mcp --review.</Verdict>
      )}
    </>
  )
}

export const isOwner = (id?: string) => id === OWNER
