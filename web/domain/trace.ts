import { empty, isContainer, type Answer, type Relation } from './model'
import { members, type Items } from './overview'

const STEPS = 200
const LINKS = 50

type Side = {
  before: Map<string, string | undefined>
  edge: string[]
  links: Map<string, Relation[]>
  there: 'from' | 'to'
}

// The shortest route from one symbol to another, searched from both ends at once. The native reader has to choose
// the same route, so the order of the IDs decides between equal ones.
export function trace({ all, get, edges }: Items, id: string, target: string): Answer {
  if (!target) throw Error('Choose a destination.')
  const a = empty()
  // Folders, files and classes act as one symbol that owns every link of their contents.
  const own = (end: string) => new Set(isContainer(get(end)) ? [end, ...members({ all }, end).keys()] : [end])
  const start = own(id)
  const goal = new Set([...own(target)].filter((end) => !start.has(end)))

  const side = (ends: Set<string>, here: 'from' | 'to', there: 'from' | 'to'): Side => {
    const links = new Map<string, Relation[]>()
    for (const edge of edges) {
      const list = links.get(edge[here])
      if (list) list.push(edge)
      else links.set(edge[here], [edge])
    }
    return { before: new Map([...ends].map((end) => [end, undefined])), edge: [...ends].sort(), links, there }
  }
  const back = ({ before }: Side, from: string) => {
    const route = []
    for (let at: string | undefined = from; at !== undefined; at = before.get(at)) route.push(at)
    return route
  }
  const search = () => {
    if (id === target) return [id]
    const near = side(start, 'from', 'to')
    const far = side(goal, 'to', 'from')
    for (let step = 0; near.edge.length && far.edge.length; step++) {
      if (step === STEPS) {
        a.partial = true
        break
      }
      const [grown, other] = near.edge.length <= far.edge.length ? [near, far] : [far, near]
      const found: string[] = []
      for (const here of grown.edge)
        for (const edge of grown.links.get(here) ?? []) {
          const next = edge[grown.there]
          if (grown.before.has(next)) continue
          grown.before.set(next, here)
          found.push(next)
        }
      grown.edge = found.sort()
      const middle = grown.edge.find((next) => other.before.has(next))
      if (middle !== undefined) return [...back(near, middle).reverse(), ...back(far, middle).slice(1)]
    }
    return []
  }

  const route = search()
  const last = route.length - 1
  a.path = route.map((at, i) => (i === 0 ? id : i === last ? target : at))
  a.nodes = a.path.map(get)
  a.distances = Object.fromEntries(a.path.map((at, i) => [at, i]))
  // The recorded links of each step.
  for (let i = 0; i < last; i++) {
    const found = edges.filter(
      (edge) =>
        (i === 0 ? start.has(edge.from) : edge.from === route[i]) &&
        (i + 1 === last ? goal.has(edge.to) : edge.to === route[i + 1])
    )
    if (found.length > LINKS) a.partial = true
    a.edges.push(...found.slice(0, LINKS).map((edge) => ({ ...edge, from: a.path[i], to: a.path[i + 1] })))
  }
  return a
}
