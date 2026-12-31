import type { Answer, Query, SymbolNode } from './model'
import type { Items } from './overview'

const symbolLimit = 3000
const linkLimit = 8000
const evidences = ['exact', 'inferred', '']

// The whole project, or everything inside one symbol, with every link between the shown symbols. Symbols that
// do not fit are counted on the symbol around them, which also takes over their links.
export function full({ all, get, edges }: Items, q: Query): Partial<Answer> {
  const below = new Map<string, string[]>()
  for (const { id, parent } of all) {
    const key = parent || ''
    if (!below.has(key)) below.set(key, [])
    below.get(key)!.push(id)
  }
  const order: string[] = []
  for (let level = below.get(q.id || '') ?? []; level.length; level = level.flatMap((id) => below.get(id) ?? []))
    order.push(...level.sort())
  const parentOf = (id: string) => {
    const { parent } = get(id)
    return parent && parent !== q.id ? parent : undefined
  }
  const place = new Map<string, number>()
  const nodes: SymbolNode[] = []
  let holders = 0
  for (const holds of [true, false]) {
    for (const id of order) {
      if (below.has(id) !== holds || nodes.length === symbolLimit) continue
      const parent = parentOf(id)
      if (parent && !place.has(parent)) continue
      const { label, type, group, planned } = get(id)
      place.set(id, nodes.length)
      const extra = { ...(group ? { group } : {}), ...(planned ? { planned } : {}) }
      nodes.push({ id, label, type, parent: parent ?? null, ...extra })
    }
    if (holds) holders = nodes.length
  }
  const hidden: Record<string, number> = Object.create(null)
  for (const id of order) {
    if (place.has(id)) continue
    const parent = parentOf(id)
    const around = parent === undefined ? undefined : place.get(parent)
    const key = around === undefined ? '' : String(around)
    hidden[key] = (hidden[key] ?? 0) + 1
    if (around !== undefined) place.set(id, around)
  }
  const kinds: string[] = []
  const bundles = new Map<string, NonNullable<Answer['links']>[number]>()
  for (const { from, to, type, evidence } of edges) {
    const [a, b] = [place.get(from), place.get(to)]
    if (a === undefined || b === undefined || a === b) continue
    if (!kinds.includes(type)) kinds.push(type)
    const kind = kinds.indexOf(type)
    const proof = evidence === 'exact' ? 0 : evidence === 'inferred' ? 1 : 2
    const known = bundles.get([a, b, kind].join())
    if (!known) bundles.set([a, b, kind].join(), [a, b, kind, proof, 1])
    else {
      known[4]++
      // One inferred relation makes the bundle inferred. Otherwise one unspecified relation decides.
      if (known[3] !== 1 && proof) known[3] = proof
    }
  }
  const links = [...bundles.values()].sort((x, y) => y[4] - x[4])
  return { nodes, holders, hidden, kinds, links: links.slice(0, linkLimit), partial: links.length > linkLimit }
}

// One "+N more" entry for every symbol whose contents did not fit.
export const remainders = ({ hidden }: Answer): SymbolNode[] =>
  Object.entries(hidden ?? {}).map(([id, count]) => ({
    id: 'more:' + id,
    label: '+' + count.toLocaleString() + ' more',
    type: 'more',
    parent: id || null,
  }))

// Turn the packed links into relations and separate the areas from the symbols inside them.
export function unpack(answer: Answer): Answer {
  const { links, kinds, holders, nodes } = answer
  if (holders === undefined) return answer
  const edges = (links ?? []).map(([from, to, kind, proof, count]) => ({
    id: [from, to, kind].join(),
    from: nodes[from].id,
    to: nodes[to].id,
    type: kinds![kind],
    evidence: evidences[proof],
    label: '',
    count,
  }))
  const hidden = Object.fromEntries(
    Object.entries(answer.hidden ?? {}).map(([place, count]) => [place && nodes[Number(place)].id, count])
  )
  return {
    ...answer,
    links: undefined,
    edges,
    hidden,
    areas: nodes.slice(0, holders),
    nodes: nodes.slice(holders),
  }
}
