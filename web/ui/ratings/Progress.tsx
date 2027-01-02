import { Equal, TrendingDown, TrendingUp, type LucideIcon } from 'lucide-react'
import { Fragment, useMemo, useState } from 'react'
import {
  commitsOf,
  progressOf,
  type Change,
  type Direction,
  type Row,
} from '../../../desktop/bridge/ratings/progress.mjs'
import type { Score } from '../../../desktop/bridge/ratings/score.mjs'
import { plural } from '../../domain/model'
import type { MapState } from '../../domain/useMap'
import type { Entry, Project } from '../../domain/work'
import { nameOf } from '../project/bits'
import { allAspects, titles } from './Scores'

const MOST = 12
const date = new Intl.DateTimeFormat('en', { dateStyle: 'medium' })
export const dayOf = (time?: string) => (time ? date.format(Date.parse(time)) : '')
export const named = (project: Project, id?: string) => {
  const agent = id && project.get('agents', id)
  return agent ? nameOf(agent) : (id ?? 'Somebody')
}
const order = [...allAspects, 'rate', 'innovation'] as const

const directions: Record<Direction, { word: string; tone: string; Icon?: LucideIcon; about: string }> = {
  improvement: { word: 'Improvement', tone: 'mint', Icon: TrendingUp, about: 'Better than the last rated commit' },
  stagnation: { word: 'Stagnation', tone: 'slate', Icon: Equal, about: 'The same as the last rated commit' },
  regression: { word: 'Regression', tone: 'rose', Icon: TrendingDown, about: 'Worse than the last rated commit' },
  first: { word: 'First rate', tone: 'slate', about: 'There is nothing yet to compare it with' },
  different: {
    word: 'Not comparable',
    tone: 'amber',
    about: 'The criteria, the repositories or the answers about them changed since the last rated commit',
  },
  unreviewed: { word: 'Not reviewed', tone: 'amber', about: 'Nobody else has checked this result' },
}

// Where a part is going with a commit. One that nobody rated says nothing about it.
export function Trend({ change }: { change?: Change }) {
  if (!change) return <span title="Nobody rated this commit">—</span>
  const { word, tone, Icon, about } = directions[change.kind]
  const by = change.by ? (change.by > 0 ? ' +' : ' −') + Math.abs(change.by).toFixed(1) : ''
  return (
    <span className="chip trend" data-tone={tone} title={about}>
      {Icon && <Icon />}
      <span>{word}</span>
      {by}
    </span>
  )
}

const Commit = ({ commit, title, at }: Pick<Row, 'commit' | 'title' | 'at'>) => (
  <th scope="row">
    <code title={commit}>{commit.slice(0, 7)}</code>
    <small className="day">{dayOf(at)}</small>
    {title && <small title={title}>{title}</small>}
  </th>
)
const Rates = ({ score }: { score?: Score }) =>
  order.map((key) => (
    <td key={key} className={key === 'rate' ? 'rate' : 'aspects'}>
      {score?.[key].toFixed(1) ?? '—'}
    </td>
  ))
const Head = ({ children }: { children: React.ReactNode }) => (
  <thead>
    <tr>
      <th scope="col">Commit</th>
      {order.map((key) => (
        <th key={key} scope="col" className={key === 'rate' ? 'rate' : 'aspects'}>
          {key === 'rate' ? 'Rate' : titles[key][0]}
        </th>
      ))}
      {children}
    </tr>
  </thead>
)

// Every commit that changed a part, the newest first. Only a comparison that somebody made for a commit gives it a rate.
export function History({ project, rating }: { project: Project; rating: Entry }) {
  const [most, setMost] = useState(MOST)
  const rows = useMemo(() => progressOf(project, rating), [project, rating])
  if (!rows.length) return null
  return (
    <section className="history">
      <h3>Commits that changed this part</h3>
      <table>
        <Head>
          <th scope="col">Change</th>
          <th scope="col" className="aspects">
            Reviewed by
          </th>
        </Head>
        <tbody>
          {rows.slice(0, most).map(({ commit, title, at, round, corrected, change }) => {
            const moved = [
              { word: 'Better', texts: change?.better },
              { word: 'Worse', texts: change?.worse },
            ].filter(({ texts }) => texts?.length)
            return (
              <Fragment key={commit}>
                <tr data-rated={!!round || undefined}>
                  <Commit commit={commit} title={title} at={at} />
                  <Rates score={round} />
                  <td>
                    <Trend change={change} />
                    {corrected > 0 && <small>{plural(corrected, 'correction')}</small>}
                  </td>
                  <td className="aspects">
                    {round?.reviewed_by?.map((id) => named(project, id)).join(', ') || '—'}
                  </td>
                </tr>
                {moved.length > 0 && (
                  <tr className="why">
                    <td colSpan={8}>
                      {moved.map(({ word, texts }) => `${word}: ${texts!.join(', ')}`).join('. ')}
                    </td>
                  </tr>
                )}
              </Fragment>
            )
          })}
        </tbody>
      </table>
      {rows.length > most && (
        <button onClick={() => setMost(most + 50)}>Show more of {plural(rows.length, 'commit')}</button>
      )}
    </section>
  )
}

type Props = { m: MapState; project: Project; ratings: Entry[]; words: string }
// The whole project, commit by commit. An empty row means that nobody compared anything for this commit.
export function Commits({ m, project, ratings, words }: Props) {
  const [most, setMost] = useState(50)
  const all = useMemo(() => commitsOf(project, ratings), [project, ratings])
  const shown = all.filter(
    ({ commit, title, parts }) =>
      !words ||
      [commit, title, ...parts.map(({ rating }) => nameOf(rating))].join(' ').toLowerCase().includes(words)
  )
  if (!all.length)
    return (
      <p className="none">
        The commits show up here as soon as an agent starts its work, because this app itself never asks Git.
      </p>
    )
  return (
    <div className="history commits">
      <p>
        Only a comparison that somebody made for a commit gives it a rate, and only once somebody else checked it.
        A commit without one stays empty.
      </p>
      <table>
        <Head>
          <th scope="col">Parts that it changed</th>
        </Head>
        <tbody>
          {shown.slice(0, most).map(({ commit, title, at, parts, rated, score }) => (
            <tr key={commit} data-rated={!!score || undefined}>
              <Commit commit={commit} title={title} at={at} />
              <Rates score={score} />
              <td>
                {parts.map(({ rating, round, change }) => (
                  <button key={rating.id} className="part" onClick={() => m.openEntry('ratings', rating.id, true)}>
                    {nameOf(rating)}
                    {round && <b>{round.rate.toFixed(1)}</b>}
                    {round && <Trend change={change} />}
                  </button>
                ))}
                {rated > 1 && <small>Average of {plural(rated, 'part')}</small>}
                {!parts.length && <small>None that has a rating</small>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {shown.length > most && (
        <button onClick={() => setMost(most + 50)}>Show more of {plural(shown.length, 'commit')}</button>
      )}
      {!shown.length && <p className="none">Nothing matches this filter.</p>}
    </div>
  )
}
