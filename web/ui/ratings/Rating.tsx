import type { Entry, Project } from '../../domain/work'
import { History } from './Progress'
import { Scores } from './Scores'
import { listsOf } from './standings'

// A rating in the panel for details.
export function Rating({ project, rating, now }: { project: Project; rating: Entry; now: number }) {
  return (
    <>
      <section className="related">
        <Scores project={project} rating={rating} />
      </section>
      {listsOf(project, rating, now).map(({ title, items, good }) => (
        <section key={title} className="related">
          <h3>{title}</h3>
          <ul className="reasons" data-good={good || undefined}>
            {items.map(({ text, note }) => (
              <li key={text + note}>
                {text}
                {note && <small>{note}</small>}
              </li>
            ))}
          </ul>
        </section>
      ))}
      <div className="related">
        <History project={project} rating={rating} />
      </div>
    </>
  )
}
