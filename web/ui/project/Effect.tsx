import { effectOf } from '../../../desktop/bridge/project/effect.mjs'
import type { MapState } from '../../domain/useMap'
import { plural } from '../../domain/model'
import type { Project } from '../../domain/work'

const about = (count: number) => 'about ' + Number(count.toPrecision(2)).toLocaleString('en')
function lasting(span: number) {
  const minutes = Math.max(1, Math.round(span / 60000))
  if (minutes < 120) return plural(minutes, 'minute')
  return minutes < 48 * 60 ? plural(Math.round(minutes / 60), 'hour') : plural(Math.round(minutes / 1440), 'day')
}

// Seven things that a shared plan should be good for, each with what the file shows about it.
export function Effect({ m, project, now }: { m: MapState; project: Project; now: number }) {
  const e = effectOf(project, now)
  const bounds = project.list('architecture').filter(({ from, to }) => from && to)
  const kept = bounds.filter(({ id }) => m.work.boundaries.get(id)?.state === 'kept').length
  const refused = (count: number, what: string) => count > 0 && `${plural(count, what)} refused`
  const rows: [string, (string | false)[], string][] = [
    [
      'Tokens',
      [
        e.answers > 0 && `${about(e.perAnswer)} for each answer to an agent`,
        e.answers > 0 && `${about(e.wholePlan)} for the whole plan`,
      ],
      'Nothing measured yet',
    ],
    [
      'Repeated work',
      [refused(e.duplicates, 'duplicate'), e.tried > 0 && plural(e.tried, 'failed attempt') + ' on record'],
      'No duplicates so far',
    ],
    [
      'Between sessions',
      [e.sessions > 0 && `${e.handedOver} of ${plural(e.sessions, 'session')} left a summary for the next one`],
      'No session has ended yet',
    ],
    [
      'Mistakes',
      [
        refused(e.unfinished, 'unfinished result'),
        e.failedChecks > 0 && plural(e.failedChecks, 'failed check') + ' on record',
        refused(e.overwrites, 'overwrite'),
      ],
      'Nothing had to be refused',
    ],
    [
      'Roadmap and rules',
      [
        e.engine > 0 && `stopped ${plural(e.engine, 'time')}, because CodingFlowNode was changed`,
        refused(e.early, 'early start'),
        refused(e.limits, 'change') && refused(e.limits, 'change') + ' by a rule',
      ],
      'Nobody tried to pass a gate or a rule',
    ],
    [
      'Speed',
      [
        e.span !== undefined && `half of the latest tasks took up to ${lasting(e.span)}`,
        e.lastWeek > 0 && plural(e.lastWeek, 'task') + ' done in seven days',
      ],
      'No claimed task is done yet',
    ],
    [
      'Architecture',
      [
        bounds.length > 0 && `${kept} of ${bounds.length} boundaries kept on the map`,
        refused(e.breaks, 'new break'),
      ],
      'No boundary says which part must not use another',
    ],
  ]
  return (
    <dl className="effect">
      {rows.map(([title, facts, none]) => {
        const found = facts.filter(Boolean)
        return (
          <div key={title}>
            <dt>{title}</dt>
            <dd className={found.length ? '' : 'none'}>{found.join(' · ') || none}</dd>
          </div>
        )
      })}
    </dl>
  )
}
