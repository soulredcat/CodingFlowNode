import { PanelRight, Search } from 'lucide-react'
import { useMemo, useState } from 'react'
import { overall, rateOf } from '../../../desktop/bridge/ratings/score.mjs'
import { plural } from '../../domain/model'
import type { MapState } from '../../domain/useMap'
import { useNow, type Entry, type Project } from '../../domain/work'
import { Details } from '../project/Details'
import { Snippet } from '../project/Setup'
import { PartSelect, Trouble, useScope, Welcome } from '../project/scope'
import { Card } from './Card'
import { Repositories } from './Repositories'
import { allAspects, aspectTitles, Level } from './Scores'

const request = `Rate the technology of this project with the tool rate. Take one part after another, such as storage, search or the interface. For each part find the three best repositories that do the same job. They can be others for every part. Read their code at a fixed version, and compare them with this project check by check. Be honest: use the same measure for all four, and favor none of them, also not this one. Afterwards plan tasks for what they do better, the most important first.`

const MOST = 30
type Props = { m: MapState; open: () => void; fail: (e: unknown) => void }

// What each part is built with and how well, next to the three best repositories that do the same job.
export function Ratings({ m, open, fail }: Props) {
  const { project } = m.work
  const { scoped } = useScope(m)
  const now = useNow()
  const [filter, setFilter] = useState('')
  const [most, setMost] = useState(MOST)
  const words = filter.trim().toLowerCase()
  const ratings = useMemo(() => {
    const score = (rating: Entry) => rateOf(project!, rating).score?.rate ?? Infinity
    // What needs work most comes first, and what has no rate yet last.
    return scoped?.list('ratings').toSorted((a, b) => score(a) - score(b)) ?? []
  }, [project, scoped])
  const shown = ratings.filter((rating) => !words || JSON.stringify(rating).toLowerCase().includes(words))
  return (
    <main className="workspace">
      <section className="center">
        <div className="toolbar">
          <h1>Ratings</h1>
          {ratings.length > 0 && (
            <>
              <div className="toggle" role="group" aria-label="Show">
                <button aria-pressed={m.view.page === 'ratings'} onClick={() => m.update({ page: 'ratings' })}>
                  Parts
                  <small>{ratings.length}</small>
                </button>
                <button
                  aria-pressed={m.view.page === 'references'}
                  onClick={() => m.update({ page: 'references' })}
                >
                  Repositories
                  <small>{new Set(ratings.flatMap(({ references }) => references ?? [])).size}</small>
                </button>
              </div>
              <PartSelect m={m} />
            </>
          )}
          <div className="spacer" />
          {ratings.length > 0 && (
            <label className="filter">
              <Search />
              <input
                aria-label="Filter ratings"
                placeholder="Filter"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
              />
            </label>
          )}
          <button title="Toggle details" aria-pressed={m.inspector} onClick={() => m.showInspector(!m.inspector)}>
            <PanelRight />
          </button>
        </div>
        <div className="page">
          <Trouble m={m} />
          {!project || !scoped ? (
            <Welcome m={m} open={open} fail={fail} />
          ) : ratings.length ? (
            m.view.page === 'references' ? (
              <Repositories m={m} project={project} ratings={ratings} words={words} fail={fail} />
            ) : (
              <>
                <Summary project={project} ratings={ratings} />
                <div className="ratings">
                  {shown.slice(0, most).map((rating) => (
                    <Card key={rating.id} m={m} project={project} rating={rating} fail={fail} />
                  ))}
                </div>
                {shown.length > most && (
                  <button onClick={() => setMost(most + MOST)}>Show more of {plural(shown.length, 'part')}</button>
                )}
                {!shown.length && <p className="none">Nothing matches this filter.</p>}
              </>
            )
          ) : (
            <Empty fail={fail} />
          )}
        </div>
      </section>
      {m.inspector && project && scoped && <Details m={m} project={project} scoped={scoped} now={now} />}
    </main>
  )
}

function Empty({ fail }: { fail: (e: unknown) => void }) {
  return (
    <div className="welcome">
      <h2>See how good each part is</h2>
      <p>
        Your coding agent compares a part of this project with the three best repositories that do the same job.
        You see what each of them is built with, and how ready, mature and advanced it is next to this project,
        from 1 to 10. The rates follow from answers that name the file that shows them, so nobody can make them up.
      </p>
      <div className="setup">
        <Snippet title="Ask your agent" text={request} fail={fail} />
      </div>
    </div>
  )
}

// The average of all parts. The three best of each part stand with it, because every part may have others.
function Summary({ project, ratings }: { project: Project; ratings: Entry[] }) {
  const { rated, score } = overall({
    ...project,
    list: (section) => (section === 'ratings' ? ratings : project.list(section)),
  })
  return (
    <section className="hero" aria-label="Summary">
      <strong>{score?.rate.toFixed(1) ?? '–'}</strong>
      <span>
        of 10
        <small>{rated ? 'Average of ' + plural(rated, 'part') : 'No part has a rate yet'}</small>
      </span>
      <dl>
        {allAspects.map((aspect) => (
          <div key={aspect} title={aspectTitles[aspect][1]}>
            <dt>{aspectTitles[aspect][0]}</dt>
            <dd>
              <Level value={score?.[aspect]} />
            </dd>
          </div>
        ))}
      </dl>
      <p>Each part has its own three best repositories. 10 means doing all that they do.</p>
    </section>
  )
}
