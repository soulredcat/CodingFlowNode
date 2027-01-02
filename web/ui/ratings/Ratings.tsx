import { Check, Copy, PanelRight, Search } from 'lucide-react'
import { Fragment, useMemo, useState } from 'react'
import { rateOf } from '../../../desktop/bridge/ratings/score.mjs'
import { overall, standingOf } from '../../../desktop/bridge/ratings/standing.mjs'
import { plural } from '../../domain/model'
import type { MapState } from '../../domain/useMap'
import { useNow, type Entry, type Project, type Section } from '../../domain/work'
import { Details } from '../project/Details'
import { Snippet } from '../project/Setup'
import { PartSelect, Trouble, useScope, Welcome } from '../project/scope'
import { useCopy } from '../useCopy'
import { Card } from './Card'
import { Commits } from './Progress'
import { Repositories } from './Repositories'
import { allAspects, Level, titles } from './Scores'
import { groups } from './standings'

const request = `Rate the technology of this project with the tool rate. Take one part after another, such as storage, search or the interface.
1. Fix what will be compared before you look for answers: criteria that matter for this part, each with its reason, and the three best repositories that do the same job. They can be others for every part. Say why you chose them, and which ones you looked at and left out.
2. Read their code at a fixed version, and answer every criterion for all four. Be honest: use the same measure for all, and favor none of them, also not this project.
3. Plan tasks for what they do better, the most important first.
Somebody else reviews it afterwards, so do not review it yourself.`

const review = `Review the ratings of this project with the tool rate_review, one after another. Open each source yourself, and answer every criterion for what the code there shows. Do not read the answers of the comparison first. Say also whether the criteria and the choice of repositories are fair. Where your answers differ, look once more, and stay with yours when you are sure.`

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
    // What needs work most comes first.
    return scoped?.list('ratings').toSorted((a, b) => score(a) - score(b)) ?? []
  }, [project, scoped])
  const shown = ratings.filter((rating) => !words || JSON.stringify(rating).toLowerCase().includes(words))
  const byState = Map.groupBy(shown, (rating) => standingOf(project!, rating, now))
  let room = most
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
                <button aria-pressed={m.view.page === 'commits'} onClick={() => m.update({ page: 'commits' })}>
                  Commits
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
            m.view.page === 'commits' ? (
              <Commits m={m} project={project} ratings={ratings} words={words} />
            ) : m.view.page === 'references' ? (
              <Repositories m={m} project={project} ratings={ratings} words={words} fail={fail} />
            ) : (
              <>
                <Summary project={project} ratings={ratings} now={now} fail={fail} />
                {groups.map(({ title, about, states }) => {
                  const own = states.flatMap((state) => byState.get(state) ?? [])
                  const some = own.slice(0, room)
                  room -= some.length
                  return (
                    some.length > 0 && (
                      <Fragment key={title}>
                        <h2 className="standing">
                          {title} <small>{own.length}</small>
                          <span>{about}</span>
                        </h2>
                        <div className="ratings">
                          {some.map((rating) => (
                            <Card key={rating.id} m={m} project={project} rating={rating} fail={fail} now={now} />
                          ))}
                        </div>
                      </Fragment>
                    )
                  )
                })}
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
        from 1 to 10. What to compare and with whom is fixed before anybody answers, every answer names the file
        that shows it, and a rate only counts once another agent came to the same answers.
      </p>
      <div className="setup">
        <Snippet title="Ask your agent" text={request} fail={fail} />
      </div>
    </div>
  )
}

// The average of the parts whose rate counts. What does not count is named beside it, so that nobody misses it.
type SummaryProps = { project: Project; ratings: Entry[]; now: number; fail: (e: unknown) => void }
function Summary({ project, ratings, now, fail }: SummaryProps) {
  const own = useMemo(
    () => ({ ...project, list: (part: Section) => (part === 'ratings' ? ratings : project.list(part)) }),
    [project, ratings]
  )
  const { counts, score } = overall(own, now)
  const waiting = counts.unreviewed + counts.disputed
  return (
    <section className="hero" aria-label="Summary">
      <strong>{score?.rate.toFixed(1) ?? '–'}</strong>
      <span>
        of 10
        <small>
          {counts.active ? 'Average of ' + plural(counts.active, 'active part') : 'No part counts yet'}
        </small>
      </span>
      <dl>
        {([...allAspects, 'innovation'] as const).map((key) => (
          <div key={key} title={titles[key][1]} className={key}>
            <dt>{titles[key][0]}</dt>
            <dd>
              <Level value={score?.[key]} />
            </dd>
          </div>
        ))}
      </dl>
      {waiting > 0 ? (
        <Ask waiting={waiting} fail={fail} />
      ) : (
        <p>Each part has its own three best repositories. 10 means doing all that they do.</p>
      )}
    </section>
  )
}

function Ask({ waiting, fail }: { waiting: number; fail: (e: unknown) => void }) {
  const { copied, copy } = useCopy(review, fail)
  return (
    <p>
      {plural(waiting, 'part')} {waiting === 1 ? 'waits' : 'wait'} for a review by another agent, or by a second
      session of yours that runs beside the first.
      <button className="bordered" onClick={copy}>
        {copied ? <Check /> : <Copy />}
        {copied ? 'Copied' : 'Copy the request'}
      </button>
    </p>
  )
}
