import { Repeat2 } from 'lucide-react'
import { useState } from 'react'
import { locationOf, plural, proof, pathTo, weigh } from '../../domain/model'
import type { MapState } from '../../domain/useMap'
import { Kind } from '../panels/Tree'

// A full map can load thousands of links. The filter searches all of them.
const rows = 500

export function Table({ m }: { m: MapState }) {
  const { view, graph } = m
  const symbols = new Map([...graph.areas, ...graph.nodes].map((n) => [n.id, n]))
  const [filter, setFilter] = useState('')
  const filtered = (s: string) => s.toLowerCase().includes(filter.toLowerCase())
  const matches = graph.edges.filter((e) =>
    filtered([symbols.get(e.from)!.label, symbols.get(e.to)!.label, e.type, e.label].join(' '))
  )
  const inspect = (id: string) => {
    m.update({ inspect: id }, true)
    m.showInspector(true)
  }
  return (
    <div className="table-area">
      <input
        placeholder="Filter loaded results"
        aria-label="Filter loaded results"
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
      />
      {view.mode === 'impact' ? (
        <table>
          <thead>
            <tr>
              <th>Caller</th>
              <th>Location</th>
              <th>Evidence</th>
            </tr>
          </thead>
          {[1, 2, 3].map((depth) => {
            const group = graph.nodes.filter(
              (n) => graph.distances[n.id] === depth && filtered(n.label + ' ' + n.file)
            )
            if (!group.length) return null
            return (
              <tbody key={depth}>
                <tr>
                  <th colSpan={3}>{depth === 1 ? 'Direct · 1 step' : 'Upstream · ' + depth + ' steps'}</th>
                </tr>
                {group.map((n) => {
                  const chain = pathTo(graph, view.id, n.id, true)
                  const certainty = proof(
                    graph.edges.filter((e) => chain.some((s, i) => e.from === s && e.to === chain[i + 1]))
                  )
                  return (
                    <tr
                      key={n.id}
                      className={n.id === view.inspect ? 'highlight' : ''}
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
                        <Badge value={certainty} />
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            )
          })}
        </table>
      ) : (
        <table>
          <thead>
            <tr>
              <th>From</th>
              <th>To</th>
              <th>Relation</th>
              <th>Evidence</th>
            </tr>
          </thead>
          <tbody>
            {matches.slice(0, rows).map((e) => {
              const a = symbols.get(e.from)!,
                b = symbols.get(e.to)!
              return (
                <tr key={e.id} className={view.inspect === e.to ? 'highlight' : ''}>
                  <td>
                    <button
                      data-tone={m.routes.get(a.id)?.tone}
                      title={locationOf(a)}
                      onClick={() => inspect(e.from)}
                    >
                      {a.label}
                    </button>
                  </td>
                  <td>
                    <button
                      data-tone={m.routes.get(b.id)?.tone}
                      title={locationOf(b)}
                      onClick={() => inspect(e.to)}
                    >
                      {b.label}
                    </button>
                  </td>
                  <td>
                    {e.from === e.to && <Repeat2 />} {e.type}
                    {e.count && e.count > 1 ? ' × ' + e.count : ''} {e.label}
                  </td>
                  <td>
                    <Badge value={proof([e])} />
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}
      <p>
        {view.mode === 'impact'
          ? plural(Math.max(0, graph.nodes.length - 1), 'potential caller') + ' loaded'
          : plural(weigh(graph.edges), 'relationship') +
            ' loaded' +
            (matches.length > rows ? ` · Showing the first ${rows} rows. Use the filter to find others.` : '')}
      </p>
    </div>
  )
}
function Badge({ value }: { value: string }) {
  return (
    <small className={'badge ' + (value === 'Inferred' ? 'warn' : '')}>
      {value === 'Inferred' ? '≈ ' : ''}
      {value}
    </small>
  )
}
