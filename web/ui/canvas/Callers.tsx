import { locationOf, plural, type SymbolNode } from '../../domain/model'
import type { MapState } from '../../domain/useMap'
import { Kind } from '../panels/Tree'
import { Badge } from './Table'

type Props = { m: MapState; filtered: (text: string) => boolean; inspect: (id: string) => void }

// Everything that can reach the chosen symbol, the nearest first.
export function Callers({ m, filtered, inspect }: Props) {
  const { view, graph, result } = m
  const groups = new Map<number, SymbolNode[]>()
  for (const n of graph.nodes) {
    const distance = graph.distances[n.id]
    if (!distance || !filtered([n.label, n.file, n.id].join(' '))) continue
    if (!groups.has(distance)) groups.set(distance, [])
    groups.get(distance)!.push(n)
  }
  const loaded = Math.max(0, graph.nodes.length - 1)
  const total = graph.reach?.total ?? loaded
  return (
    <>
      <table>
        <thead>
          <tr>
            <th>Caller</th>
            <th>Location</th>
            <th>Evidence</th>
          </tr>
        </thead>
        {[...groups].map(([distance, nodes]) => (
          <tbody key={distance}>
            <tr>
              <th colSpan={3}>
                {distance === 1 ? 'Direct · 1 step' : 'Upstream · ' + distance + ' steps'}
                <small>{plural(graph.reach?.counts[distance] ?? nodes.length, 'caller')}</small>
              </th>
            </tr>
            {nodes.map((n) => (
              <tr
                key={n.id}
                className={n.id === view.inspect ? 'highlight' : ''}
                data-fresh={m.fresh.has(n.id) || undefined}
                onClick={() => inspect(n.id)}
              >
                <td>
                  <button data-tone={m.routes.get(n.id)?.tone}>
                    <Kind node={n} />
                    {n.label}
                  </button>
                </td>
                <td>{locationOf(n)}</td>
                <td>
                  <Badge value={m.ways.get(n.id)?.certainty ?? 'Unspecified'} />
                </td>
              </tr>
            ))}
          </tbody>
        ))}
      </table>
      <p>
        {(loaded < total ? loaded.toLocaleString() + ' of ' : '') + plural(total, 'potential caller') + ' loaded'}
        {graph.more && (
          <button className="bordered" disabled={result.busy} onClick={result.more}>
            {result.busy ? 'Loading…' : 'Load more'}
          </button>
        )}
        {result.error && <span role="alert">{result.error}</span>}
      </p>
    </>
  )
}
