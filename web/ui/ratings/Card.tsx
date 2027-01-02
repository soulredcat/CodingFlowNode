import { ChevronDown, ChevronRight } from 'lucide-react'
import { useState } from 'react'
import { changedBy, isOwnWork, rateOf } from '../../../desktop/bridge/ratings/score.mjs'
import { plural } from '../../domain/model'
import { keyOf } from '../../domain/work'
import { Chip, nameOf, Person } from '../project/bits'
import { Comparison, type Check, type Props } from './Comparison'
import { aspectTitles, Scores } from './Scores'

// How many of the best do it, and what is missing here.
export function gapOf({ about, own, best }: Check) {
  const count = best.filter(({ does }) => does !== 'no').length
  return (
    `${aspectTitles[about][0]} · ${count} of ${best.length} do it` +
    (own === 'partly' ? ', this project partly' : '')
  )
}

export function Card({ m, project, rating, fail }: Props) {
  const [open, setOpen] = useState(false)
  const key = keyOf('ratings', rating.id)
  const { doubts, score, behind, ahead } = rateOf(project, rating)
  const checks = rating.checks ?? []
  return (
    <section
      className="rating"
      aria-label={nameOf(rating)}
      aria-current={m.view.entry === key || undefined}
      data-fresh={m.work.changed.has(key) || undefined}
    >
      <div className="head">
        <button onClick={() => m.openEntry('ratings', rating.id, true)}>
          <b>{nameOf(rating)}</b>
          {rating.text && <small>{rating.text}</small>}
        </button>
        {changedBy(project, rating).length > 0 && <Chip state="outdated" />}
        <strong aria-label={score ? score.rate.toFixed(1) + ' of 10' : 'Not rated'}>
          {score?.rate.toFixed(1) ?? '–'}
        </strong>
      </div>
      <div className="body">
        <Scores project={project} rating={rating} />
        {doubts.length ? (
          <div>
            <h3>It has no rate, because</h3>
            <ul className="reasons">
              {doubts.slice(0, 4).map((doubt) => (
                <li key={doubt}>{doubt}</li>
              ))}
            </ul>
            {doubts.length > 4 && <small>and {doubts.length - 4} more</small>}
          </div>
        ) : (
          <div>
            <h3>{behind.length ? 'What the best do better' : 'Nothing that the best do is missing'}</h3>
            <ol>
              {behind.slice(0, 3).map((check) => (
                <li key={check.text}>
                  {check.text}
                  <small>{gapOf(check)}</small>
                </li>
              ))}
            </ol>
            {ahead.length > 0 && <small>Ahead of all three in {plural(ahead.length, 'check')}</small>}
          </div>
        )}
      </div>
      <div className="foot">
        {checks.length > 0 && (
          <button className="unfold" aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? <ChevronDown /> : <ChevronRight />}
            {open ? 'Hide' : 'Show'} the comparison · {plural(checks.length, 'check')}
          </button>
        )}
        {rating.by && (
          <small>
            Compared by <Person project={project} id={rating.by} />
            {isOwnWork(project, rating) && 'who works on this part'}
          </small>
        )}
      </div>
      {open && <Comparison m={m} project={project} rating={rating} fail={fail} />}
    </section>
  )
}
