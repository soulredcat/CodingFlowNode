import { changedBy, rateOf } from '../../../desktop/bridge/ratings/score.mjs'
import type { Entry, Project } from '../../domain/work'
import { nameOf } from '../project/bits'
import { gapOf } from './Card'
import { Scores } from './Scores'

const AHEAD = 'Ahead of all three'

// A rating in the panel for details.
export function Rating({ project, rating }: { project: Project; rating: Entry }) {
  const { doubts, behind, ahead } = rateOf(project, rating)
  const changed = changedBy(project, rating)
  const lists: [string, { text: string; note?: string }[]][] = [
    ['It has no rate, because', doubts.map((text) => ({ text }))],
    ['Changed since by', changed.map((task) => ({ text: nameOf(task) }))],
    [
      'What the best do better',
      doubts.length ? [] : behind.map((check) => ({ text: check.text, note: gapOf(check) })),
    ],
    [AHEAD, doubts.length ? [] : ahead.map(({ text, note }) => ({ text, note }))],
  ]
  return (
    <>
      <section className="related">
        <Scores project={project} rating={rating} />
      </section>
      {lists.map(
        ([title, items]) =>
          items.length > 0 && (
            <section key={title} className="related">
              <h3>{title}</h3>
              <ul className="reasons" data-good={title === AHEAD || undefined}>
                {items.map(({ text, note }) => (
                  <li key={text}>
                    {text}
                    {note && <small>{note}</small>}
                  </li>
                ))}
              </ul>
            </section>
          )
      )}
    </>
  )
}
