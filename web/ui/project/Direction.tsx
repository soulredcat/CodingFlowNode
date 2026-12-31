import { Ban, Compass, SquareCheck, Square } from 'lucide-react'
import { gapsOf, nextStep } from '../../../desktop/bridge/project/direction.mjs'
import { progressOf } from '../../../desktop/bridge/project/rules.mjs'
import type { MapState } from '../../domain/useMap'
import { parts, type Project } from '../../domain/work'
import { Bar, icons, Line, nameOf, titles } from './bits'

// Texts name entries like task3 "Title". Every second piece is one of those, with its entry when there is one.
const piecesOf = (project: Project, text: string) =>
  text.split(/([^\s"]+ "[^"]*")/).map((piece, place) => {
    const id = place % 2 ? piece.slice(0, piece.indexOf(' ')) : ''
    const section = id && parts.find((part) => project.get(part, id))
    return { piece, id, section, name: section ? nameOf(project.get(section, id)!) : '' }
  })

// The same text for places that are too small for links.
export const readable = (project: Project, text: string) =>
  piecesOf(project, text)
    .map(({ piece, section, name }) => (section ? `“${name}”` : piece))
    .join('')

export function Named({ m, project, text }: { m: MapState; project: Project; text: string }) {
  return piecesOf(project, text).map(({ piece, id, section, name }, place) =>
    section ? (
      <button key={place} className="mention" onClick={() => m.openEntry(section, id, true)}>
        {name}
      </button>
    ) : (
      piece
    )
  )
}

// Where the project goes: what it should achieve, what it leaves out and what comes next.
export function Direction({
  m,
  project,
  scoped,
  now,
}: {
  m: MapState
  project: Project
  scoped: Project
  now: number
}) {
  const progress = progressOf(project, scoped.list('tasks'))
  const goals = project.list('goals').filter((goal) => !goal.parent)
  const limits = project.list('limits')
  return (
    <section className="panel lead" aria-label="Direction">
      {project.summary && <p>{project.summary}</p>}
      <div className="next">
        <Compass />
        <p>
          <b>Next</b>
          <Named m={m} project={project} text={nextStep(project)} />
        </p>
      </div>
      {goals.map((goal) => (
        <div key={goal.id} className="goal">
          <Line m={m} section="goals" entry={goal} now={now} />
          {goal.status === 'open' && !!goal.criteria?.length && (
            <ul className="steps">
              {goal.criteria.map((step, place) => (
                <li key={place}>
                  {step.done ? <SquareCheck className="mint" aria-label="Met" /> : <Square aria-label="Not met" />}
                  {step.text}
                </li>
              ))}
            </ul>
          )}
        </div>
      ))}
      {!goals.length && <p className="none">No goal recorded yet.</p>}
      {limits.length > 0 && (
        <div className="limits">
          <h3>Not part of it</h3>
          {limits.map((limit) => (
            <button key={limit.id} title={limit.text} onClick={() => m.openEntry('limits', limit.id, true)}>
              <Ban />
              {nameOf(limit)}
            </button>
          ))}
        </div>
      )}
      <div className="total">
        <strong>{progress.total ? Math.round((100 * progress.done) / progress.total) : 0}%</strong>
        <Bar {...progress} />
        <small>
          {progress.done} of {progress.total} tasks done · {progress.proven} with passed evidence
        </small>
      </div>
    </section>
  )
}

// What an agent would have to guess.
export function Gaps({ m, project, now }: { m: MapState; project: Project; now: number }) {
  return gapsOf(project)
    .slice(0, 8)
    .map(({ section, id, text }) => {
      const entry = project.get(section, id)
      if (entry)
        return <Line key={section + id + text} m={m} section={section} entry={entry} now={now} note={text} plain />
      const Icon = icons[section]
      return (
        <button key={section + text} className="line" onClick={() => m.update({ page: section, entry: '' })}>
          <Icon />
          <span>
            <b>{titles[section]}</b>
            <small>{text}</small>
          </span>
        </button>
      )
    })
}
