import { CircleCheck, CircleDashed, CircleMinus } from 'lucide-react'
import { rateOf } from '../../../desktop/bridge/ratings/score.mjs'
import type { MapState } from '../../domain/useMap'
import type { Entry, Project } from '../../domain/work'
import { nameOf, NodeLink } from '../project/bits'
import { CopyLink } from './CopyLink'
import { allAspects, aspectTitles } from './Scores'

export type Props = { m: MapState; project: Project; rating: Entry; fail: (e: unknown) => void }
export type Check = NonNullable<Entry['checks']>[number]

const answers = {
  yes: { word: 'Yes', Icon: CircleCheck },
  partly: { word: 'Partly', Icon: CircleDashed },
  no: { word: 'No', Icon: CircleMinus },
}
const Answer = ({ does }: { does: Check['own'] }) => {
  const { word, Icon } = answers[does]
  return (
    <span className="answer" data-does={does}>
      <Icon />
      {word}
    </span>
  )
}

// Every answer that the rates follow from, with the file that shows it.
export function Comparison({ m, project, rating, fail }: Props) {
  const { best } = rateOf(project, rating)
  const names = best.map(({ reference }) => ({ id: reference.id, name: nameOf(reference) }))
  const cell = (does: Check['own'], name: string, link?: string) =>
    link ? (
      <CopyLink link={link} fail={fail} label={`${name}: ${answers[does].word}`}>
        <Answer does={does} />
      </CopyLink>
    ) : (
      <Answer does={does} />
    )
  return (
    <div className="comparison">
      <table>
        <thead>
          <tr>
            <th scope="col">Check</th>
            <th scope="col">This project</th>
            {names.map(({ id, name }, place) => (
              <th key={id} scope="col">
                {place + 1} {name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr>
            <th scope="row">Built with</th>
            <td>{rating.technology}</td>
            {names.map(({ id, name }) => {
              const use = rating.uses?.find(({ reference }) => reference === id)
              return (
                <td key={id}>
                  {use?.link ? (
                    <CopyLink link={use.link} fail={fail} label={`${name}: ${use.technology}`}>
                      {use.technology}
                    </CopyLink>
                  ) : (
                    (use?.technology ?? '–')
                  )}
                </td>
              )
            })}
          </tr>
        </tbody>
        {allAspects.map((aspect) => {
          const checks = (rating.checks ?? []).filter(({ about }) => about === aspect)
          const [title, question] = aspectTitles[aspect]
          return (
            checks.length > 0 && (
              <tbody key={aspect}>
                <tr className="aspect">
                  <th scope="rowgroup" colSpan={2 + names.length}>
                    {title} <small>{question}</small>
                  </th>
                </tr>
                {checks.map((check) => (
                  <tr key={check.text}>
                    <th scope="row">
                      {check.text}
                      {check.note && <small>{check.note}</small>}
                      {check.at && <NodeLink m={m} id={check.at} />}
                    </th>
                    <td>
                      <Answer does={check.own} />
                    </td>
                    {names.map(({ id, name }) => {
                      const found = check.best.find(({ reference }) => reference === id)
                      return <td key={id}>{found ? cell(found.does, name, found.link) : '–'}</td>
                    })}
                  </tr>
                ))}
              </tbody>
            )
          )
        })}
      </table>
    </div>
  )
}
