import { referencesOf } from '../../../desktop/bridge/ratings/doubts.mjs'
import type { Entry, Project } from '../../domain/work'
import { nameOf } from '../project/bits'
import { CopyLink } from './CopyLink'
import { dayOf, named } from './Progress'

type Props = { project: Project; rating: Entry; fail: (e: unknown) => void }

// Why it was measured like this, and what came out before.
export function Record({ project, rating, fail }: Props) {
  const { search, considered = [], changes = [], chosen = [] } = rating
  return (
    <div className="record">
      <section>
        <h3>How the three were chosen</h3>
        {search && <p>{search}</p>}
        <ul>
          {referencesOf(project, rating).map((reference) => (
            <li key={reference.id}>
              <b>{nameOf(reference)}</b>
              <small>{chosen.find((entry) => entry.reference === reference.id)?.why ?? reference.text}</small>
            </li>
          ))}
        </ul>
      </section>
      {considered.length > 0 && (
        <section>
          <h3>Looked at and left out</h3>
          <ul>
            {considered.map(({ title, link, why }) => (
              <li key={link}>
                <CopyLink link={link} fail={fail}>
                  {title}
                </CopyLink>
                <small>{why}</small>
              </li>
            ))}
          </ul>
        </section>
      )}
      {changes.length > 0 && (
        <section>
          <h3>Changed after the first answers</h3>
          <ul>
            {changes.toReversed().map(({ at, by, why, text }) => (
              <li key={at}>
                {why}
                <small>
                  {text} {named(project, by)}, {dayOf(at)}
                </small>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
