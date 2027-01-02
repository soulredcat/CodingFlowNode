import { Star } from 'lucide-react'
import { useMemo, useState } from 'react'
import { rateOf } from '../../../desktop/bridge/ratings/score.mjs'
import { plural } from '../../domain/model'
import type { MapState } from '../../domain/useMap'
import { keyOf, type Entry, type Project } from '../../domain/work'
import { nameOf } from '../project/bits'
import { CopyLink } from './CopyLink'
import { Level } from './Scores'

const MOST = 100
const compact = new Intl.NumberFormat('en', { notation: 'compact' })

// Every repository that some part is compared with. Each part has its own three, so there can be hundreds.
export function repositoriesOf(project: Project, ratings: Entry[]) {
  const found = new Map<string, { reference: Entry; parts: Entry[]; rates: number[] }>()
  for (const rating of ratings)
    for (const { reference, score } of rateOf(project, rating).best) {
      const own = found.get(reference.id) ?? { reference, parts: [], rates: [] }
      own.parts.push(rating)
      if (score) own.rates.push(score.rate)
      found.set(reference.id, own)
    }
  return [...found.values()].sort(
    (a, b) => b.parts.length - a.parts.length || (b.reference.stars ?? 0) - (a.reference.stars ?? 0)
  )
}

type Props = { m: MapState; project: Project; ratings: Entry[]; words: string; fail: (e: unknown) => void }
export function Repositories({ m, project, ratings, words, fail }: Props) {
  const [most, setMost] = useState(MOST)
  const all = useMemo(() => repositoriesOf(project, ratings), [project, ratings])
  const shown = all.filter(
    ({ reference, parts }) =>
      !words || (JSON.stringify(reference) + parts.map(nameOf).join(' ')).toLowerCase().includes(words)
  )
  return (
    <div className="repositories">
      <table>
        <thead>
          <tr>
            <th scope="col">Repository</th>
            <th scope="col">Compared for</th>
            <th scope="col">Stars</th>
            <th scope="col" title="The average of these parts">
              Rate
            </th>
          </tr>
        </thead>
        <tbody>
          {shown.slice(0, most).map(({ reference, parts, rates }) => (
            <tr key={reference.id} aria-current={m.view.entry === keyOf('references', reference.id) || undefined}>
              <th scope="row">
                <button className="pick" onClick={() => m.openEntry('references', reference.id, true)}>
                  {nameOf(reference)}
                </button>
                <small>{reference.text}</small>
                <CopyLink link={reference.link!} fail={fail}>
                  {reference.link!.replace('https://', '')} · {reference.version}
                </CopyLink>
              </th>
              <td>
                {parts.slice(0, 6).map((rating) => (
                  <button key={rating.id} className="pick" onClick={() => m.openEntry('ratings', rating.id)}>
                    {nameOf(rating)}
                  </button>
                ))}
                {parts.length > 6 && <small>and {parts.length - 6} more</small>}
              </td>
              <td>
                {!!reference.stars && (
                  <span className="stars" title={plural(reference.stars, 'star')}>
                    <Star />
                    {compact.format(reference.stars)}
                  </span>
                )}
              </td>
              <td>
                <Level
                  value={rates.length ? rates.reduce((sum, rate) => sum + rate, 0) / rates.length : undefined}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {shown.length > most && (
        <button onClick={() => setMost(most + MOST)}>Show more of {shown.length.toLocaleString()}</button>
      )}
      {!shown.length && <p className="none">Nothing matches this filter.</p>}
    </div>
  )
}
