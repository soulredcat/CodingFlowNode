import { aspects } from '../../../desktop/bridge/project/schema.mjs'
import { rateOf, type Score } from '../../../desktop/bridge/ratings/score.mjs'
import type { Entry, Project } from '../../domain/work'
import { nameOf } from '../project/bits'

type Aspect = 'ready' | 'mature' | 'advanced'
export const aspectTitles: Record<Aspect, [string, string]> = {
  ready: ['Ready', 'Can people rely on it today?'],
  mature: ['Mature', 'Has it proven itself?'],
  advanced: ['Advanced', 'How modern and capable is the technology?'],
}
export const allAspects = aspects as Aspect[]

// A rate with a bar from 1 to 10.
export function Level({ value }: { value?: number }) {
  return (
    <span className="level">
      {value?.toFixed(1) ?? '–'}
      <i aria-hidden="true">
        <span style={{ width: (value ?? 0) * 10 + '%' }} />
      </i>
    </span>
  )
}

// What this project and the three others build a part with, and how well, all on one scale.
export function Scores({ project, rating }: { project: Project; rating: Entry }) {
  const { score, best } = rateOf(project, rating)
  const rows: { key: string; name: string; technology?: string; score?: Score }[] = [
    { key: '', name: 'This project', technology: rating.technology, score },
    ...best.map(({ reference, ...rest }) => ({ key: reference.id, name: nameOf(reference), ...rest })),
  ]
  return (
    <table className="scores">
      <thead>
        <tr>
          <th scope="col">Repository and technology</th>
          {allAspects.map((aspect) => (
            <th key={aspect} scope="col" title={aspectTitles[aspect][1]}>
              {aspectTitles[aspect][0]}
            </th>
          ))}
          <th scope="col">Rate</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(({ key, name, technology, score }, place) => (
          <tr key={key} className={key ? '' : 'own'}>
            <th scope="row">
              {place > 0 && <b>{place}</b>}
              {name}
              <small>{technology}</small>
            </th>
            {allAspects.map((aspect) => (
              <td key={aspect}>
                <Level value={score?.[aspect]} />
              </td>
            ))}
            <td>
              <Level value={score?.rate} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
