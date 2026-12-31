import { ago, type Entry, type Project } from '../../domain/work'
import { Chip, nameOf } from './bits'

// What agents wrote to each other, and the outcome.
export function Thread({ project, entry, now }: { project: Project; entry: Entry; now: number }) {
  const { messages = [], outcome } = entry
  return (
    <ol className="thread" aria-label={'Discussion: ' + nameOf(entry)}>
      {messages.map(({ by, at, kind, text }, place) => {
        const agent = project.get('agents', by)
        return (
          <li key={place}>
            <small>
              <b>{agent ? nameOf(agent) : (by ?? 'Somebody')}</b>
              {ago(at, now)}
              {kind && kind !== 'comment' && <Chip state={kind} />}
            </small>
            <p className="prose">{text}</p>
          </li>
        )
      })}
      {outcome && (
        <li className="outcome">
          <small>
            <b>Outcome</b>
          </small>
          <p className="prose">{outcome}</p>
        </li>
      )}
    </ol>
  )
}
