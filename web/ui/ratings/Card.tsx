import { ChevronDown, ChevronRight, GitCommitHorizontal } from 'lucide-react'
import { useState } from 'react'
import { progressOf } from '../../../desktop/bridge/ratings/progress.mjs'
import { rateOf } from '../../../desktop/bridge/ratings/score.mjs'
import { reviewOf, standingOf } from '../../../desktop/bridge/ratings/standing.mjs'
import { plural } from '../../domain/model'
import { keyOf } from '../../domain/work'
import { Chip, nameOf, Person } from '../project/bits'
import { Comparison, type Props } from './Comparison'
import { History, Trend } from './Progress'
import { Record } from './Record'
import { Scores } from './Scores'
import { listsOf, reviewedSoFar } from './standings'

const MOST = 3

export function Card({ m, project, rating, fail, now }: Props & { now: number }) {
  const [open, setOpen] = useState(false)
  const key = keyOf('ratings', rating.id)
  const { score, ahead } = rateOf(project, rating)
  const standing = standingOf(project, rating, now)
  const { reviewers } = reviewOf(project, rating)
  const change = progressOf(project, rating).find(({ round }) => round)?.change
  const moved = change?.by ? change : undefined
  const [first] = listsOf(project, rating, now)
  const shown = first && !first.good ? first : undefined
  const checks = rating.checks ?? []
  const progress = score && reviewedSoFar(project, rating)
  return (
    <section
      className="rating"
      aria-label={nameOf(rating)}
      aria-current={m.view.entry === key || undefined}
      data-fresh={m.work.changed.has(key) || undefined}
      data-standing={standing}
    >
      <div className="head">
        <button onClick={() => m.openEntry('ratings', rating.id, true)}>
          <b>{nameOf(rating)}</b>
          {rating.text && <small>{rating.text}</small>}
        </button>
        {standing !== 'active' ? <Chip state={standing} /> : moved && <Trend change={moved} />}
        <strong aria-label={score ? score.rate.toFixed(1) + ' of 10' : 'Not rated'}>
          {score?.rate.toFixed(1) ?? '–'}
        </strong>
      </div>
      <div className="body">
        <Scores project={project} rating={rating} />
        <div>
          <h3>{shown?.title ?? 'Nothing that the best do is missing'}</h3>
          <ol>
            {shown?.items.slice(0, MOST).map(({ text, note }) => (
              <li key={text + note}>
                {text}
                {note && <small>{note}</small>}
              </li>
            ))}
          </ol>
          {shown && shown.items.length > MOST && <small>and {shown.items.length - MOST} more</small>}
          {standing === 'active' && ahead.length > 0 && (
            <small>Ahead of all three in {plural(ahead.length, 'criterion', 'criteria')}</small>
          )}
        </div>
      </div>
      <div className="foot">
        {checks.length > 0 && (
          <button className="unfold" aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? <ChevronDown /> : <ChevronRight />}
            {open ? 'Hide' : 'Show'} the comparison · {plural(checks.length, 'criterion', 'criteria')}
          </button>
        )}
        <small>
          {rating.commit && (
            <span className="commit" title={'The code of commit ' + rating.commit}>
              <GitCommitHorizontal />
              {rating.commit.slice(0, 7)}
            </span>
          )}
          {rating.by && (
            <>
              {rating.rated_at ? 'Compared by' : 'Planned by'} <Person project={project} id={rating.by} />
            </>
          )}
          {reviewers.length > 0 && 'reviewed by'}
          {reviewers.map((id) => (
            <Person key={id} project={project} id={id} />
          ))}
          {progress}
        </small>
      </div>
      {open && (
        <>
          <Comparison m={m} project={project} rating={rating} fail={fail} />
          <History project={project} rating={rating} />
          <Record project={project} rating={rating} fail={fail} />
        </>
      )}
    </section>
  )
}
