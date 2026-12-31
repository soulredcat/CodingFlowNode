import { empty, proof, type Answer, type Query, type Relation } from './model'
import { owned, type Items } from './overview'

const PAGE = 500

// Everything that can reach a symbol, the nearest first and then in the order of the IDs. The native reader has to
// find the same.
export function impact({ all, get, edges }: Items, q: Query): Answer {
  const a = empty()
  const id = q.id!
  const limit = q.depth || Infinity
  const own = owned({ all, get }, id)
  const callers = new Map<string, string[]>()
  for (const { from, to } of edges) {
    const list = callers.get(to)
    if (list) list.push(from)
    else callers.set(to, [from])
  }
  const distance = new Map([...own].map((end) => [end, 0]))
  const steps = [[id]]
  for (let edge = [...own]; steps.length <= limit;) {
    const found = new Set(edge.flatMap((end) => callers.get(end) ?? []).filter((from) => !distance.has(from)))
    if (!found.size) break
    edge = [...found].sort()
    for (const from of edge) distance.set(from, steps.length)
    steps.push(edge)
  }

  const list = steps.flat()
  const place = new Map(list.map((at, i) => [at, i]))
  const start = Number(q.after) || 0
  const page = list.slice(start, start + PAGE)
  if (start + PAGE < list.length) a.more = String(start + PAGE)
  a.nodes = page.map(get)
  a.distances = Object.fromEntries(page.map((at) => [at, distance.get(at)!]))
  a.reach = {
    total: list.length - 1,
    furthest: steps.length - 1,
    counts: Object.fromEntries(
      [...new Set(Object.values(a.distances))].filter(Boolean).map((step) => [step, steps[step].length])
    ),
  }
  // A link belongs to the page of its later end. Links that stay inside a folder do not affect anything around it.
  const shown: [Relation, number, number][] = []
  for (const edge of edges) {
    if (!distance.has(edge.from) || !distance.has(edge.to) || distance.get(edge.to)! >= limit) continue
    if (own.has(edge.from) && own.has(edge.to) && (edge.from !== id || edge.to !== id)) continue
    const [from, to] = [edge.from, edge.to].map((end) => (own.has(end) ? id : end))
    const [caller, called] = [place.get(from)!, place.get(to)!]
    const later = Math.max(caller, called)
    if (later < start || later >= start + PAGE) continue
    // The links of the shortest routes come first.
    shown.push([{ ...edge, from, to }, later, caller < called ? Infinity : called])
  }
  a.edges = shown.sort((x, y) => x[1] - y[1] || (x[2] === y[2] ? 0 : x[2] - y[2])).map(([edge]) => edge)
  return a
}

const certainties = ['Recorded', 'Unspecified', 'Inferred'] as const
export type Upstream = Map<string, { next: string; certainty: (typeof certainties)[number] }>

// The next symbol on the way from each caller to the start, and how certain that whole way is. Among the shortest
// ways, the most certain one counts.
export function waysBack({ nodes, edges, distances }: Answer): Upstream {
  const steps = new Map<string, Map<string, Relation[]>>()
  for (const edge of edges) {
    if (distances[edge.from] !== distances[edge.to] + 1) continue
    if (!steps.has(edge.from)) steps.set(edge.from, new Map())
    const next = steps.get(edge.from)!
    next.set(edge.to, [...(next.get(edge.to) ?? []), edge])
  }
  const ways: Upstream = new Map()
  for (const { id } of nodes)
    for (const [next, links] of steps.get(id) ?? []) {
      const rest = ways.get(next)?.certainty ?? 'Recorded'
      const worst = Math.max(certainties.indexOf(proof(links)), certainties.indexOf(rest))
      const best = ways.get(id)
      if (!best || worst < certainties.indexOf(best.certainty))
        ways.set(id, { next, certainty: certainties[worst] })
    }
  return ways
}
export function wayFrom(ways: Upstream, id: string) {
  const way = [id]
  for (let at = ways.get(id); at; at = ways.get(at.next)) way.push(at.next)
  return way.length > 1 ? way : []
}
