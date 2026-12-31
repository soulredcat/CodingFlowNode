import { empty, isContainer, type Answer, type Query, type Relation, type SymbolNode } from './model'

export type Items = {
  all: SymbolNode[]
  get: (id: string) => SymbolNode
  // Relations and symbols that pass the current filters.
  edges: Relation[]
}

// Everything below a symbol, each with the direct child that holds it.
export function members({ all }: Pick<Items, 'all'>, id: string) {
  const below = new Map<string, string[]>()
  for (const { id, parent } of all) {
    const key = parent || ''
    if (!below.has(key)) below.set(key, [])
    below.get(key)!.push(id)
  }
  const inside = new Map((below.get(id) ?? []).map((child) => [child, child]))
  for (const [id, top] of inside) for (const child of below.get(id) ?? []) inside.set(child, top)
  return inside
}

// Show what a project, folder, file or class holds. Links of everything inside move up to its direct
// children. Links that leave it move up to the widest symbol that does not hold it as well.
export function overview({ all, get, edges }: Items, q: Query): Answer {
  const id = q.id || ''
  const inside = members({ all }, id)
  const above = new Set<string>()
  for (let at: string | null | undefined = id; at; at = get(at).parent) above.add(at)
  if (id) inside.set(id, id)
  const lift = (end: string) => {
    if (inside.has(end)) return inside.get(end)!
    let widest = end
    for (let at = get(end).parent; at && !above.has(at); at = get(at).parent) widest = at
    return widest
  }
  const bundles = new Map<string, Relation[]>()
  for (const edge of edges) {
    const [leaves, enters] = [inside.has(edge.from), inside.has(edge.to)]
    if (!leaves && !enters) continue
    if ((!enters && q.direction === 'in') || (!leaves && q.direction === 'out')) continue
    const [from, to] = [lift(edge.from), lift(edge.to)]
    if (from === to) continue
    const key = JSON.stringify([from, to, edge.type])
    if (!bundles.has(key)) bundles.set(key, [])
    bundles.get(key)!.push(edge)
  }
  const a = { ...empty(), overview: true }
  const add = (id: string) => {
    if (Object.hasOwn(a.distances, id)) return true
    if (a.nodes.length >= 120) return false
    a.distances[id] = inside.has(id) ? 0 : 1
    a.nodes.push(get(id))
    return true
  }
  for (const [key, found] of [...bundles].sort((x, y) => y[1].length - x[1].length)) {
    const [from, to, type] = JSON.parse(key)
    if (a.edges.length >= 240 || !add(from) || !add(to)) {
      a.partial = true
      break
    }
    const evidence = found.some((e) => e.evidence === 'inferred')
      ? 'inferred'
      : found.every((e) => e.evidence === 'exact')
        ? 'exact'
        : ''
    a.edges.push({ id: key, from, to, type, evidence, label: '', count: found.length })
  }
  // Children without links still count. They are only listed when there is nothing else to draw.
  const quiet = [...inside].filter(([at, top]) => at === top && at !== id && !Object.hasOwn(a.distances, at))
  a.idle = quiet.length
  if (!a.edges.length) for (const [at] of quiet.slice(0, 40)) add(at)
  return a
}

// Folders, files and classes act as one symbol that owns every link of its contents.
export function contract({ all, get, edges }: Items, start: string, target: string): Relation[] {
  const holders = new Map<string, string>()
  for (const end of [start, target]) {
    if (!end || !isContainer(get(end))) continue
    for (const id of members({ all }, end).keys()) if (id !== start && !holders.has(id)) holders.set(id, end)
  }
  if (!holders.size) return edges
  return edges
    .map((e) => ({ ...e, from: holders.get(e.from) ?? e.from, to: holders.get(e.to) ?? e.to, whole: e }))
    .filter((e) => e.from !== e.to || (e.whole.from === e.from && e.whole.to === e.to))
    .map(({ whole: _, ...e }) => e)
}
