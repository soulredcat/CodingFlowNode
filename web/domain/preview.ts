import {
  empty,
  isContainer,
  unavailable,
  type Query,
  type Relation,
  type Source,
  type SymbolNode,
  type Session,
} from './model'
import { full } from './full'
import { impact } from './impact'
import { overview } from './overview'
import { structure } from './structure'
import { trace } from './trace'

function text(v: unknown): v is string {
  return typeof v === 'string' && v.trim().length > 0 && v.length <= 2048
}
export async function preview(file: File): Promise<{ session: Session; query: Source }> {
  if (file.size > 10 * 1024 * 1024) throw Error('Use the desktop reader for maps larger than 10 MiB.')
  let input
  try {
    input = JSON.parse(await file.text())
  } catch {
    throw Error('Browser preview expects a JSON map. Open .cfn files in the desktop app.')
  }
  if (input?.version !== 1 || !text(input.project) || !Array.isArray(input.nodes) || !Array.isArray(input.edges))
    throw Error('Choose a version 1 map with a project, nodes and edges.')
  if (input.nodes.length > 10000 || input.edges.length > 50000)
    throw Error('Use cfn-pack and the desktop reader for this map.')
  const nodes = new Map<string, SymbolNode>()
  for (const n of input.nodes) {
    if (!text(n?.id) || !text(n.label) || !text(n.type) || nodes.has(n.id))
      throw Error('Invalid or duplicate symbol ID, name or type.')
    for (const key of ['file', 'summary', 'signature', 'parent', 'status'])
      if (key in n && typeof n[key] !== 'string') throw Error('Invalid symbol field: ' + key)
    if ('tags' in n && (!Array.isArray(n.tags) || !n.tags.every(text))) throw Error('Invalid tags.')
    if ('group' in n && !(text(n.group) && n.group.split('/').every(text))) throw Error('Invalid group path.')
    if ('line' in n && (!Number.isSafeInteger(n.line) || n.line < 1)) throw Error('Invalid line.')
    nodes.set(n.id, { ...n, planned: Object.hasOwn(n, 'status'), children: false })
  }
  let missingParents = 0
  const finished = new Set<string>()
  for (const node of nodes.values()) {
    let cursor: SymbolNode | undefined = node
    const chain = new Set<SymbolNode>()
    while (cursor && !finished.has(cursor.id)) {
      if (chain.has(cursor)) throw Error('The folder hierarchy contains a cycle.')
      chain.add(cursor)
      if (cursor.parent && !nodes.has(cursor.parent)) {
        cursor.parent = null
        missingParents++
      }
      cursor = cursor.parent ? nodes.get(cursor.parent) : undefined
    }
    let planned = !!cursor?.planned
    for (const n of Array.from(chain).reverse()) {
      n.planned = planned = planned || !!n.planned
      finished.add(n.id)
    }
  }
  const coverage: Record<string, string> = Object.create(null)
  for (const [key, value] of Object.entries(input.coverage ?? {}))
    coverage[key] = value === 'full' ? 'full' : 'partial'
  const edges: Relation[] = []
  for (const raw of input.edges) {
    if (!text(raw?.from) || !text(raw.to) || !text(raw.type)) throw Error('Invalid relationship.')
    if (!nodes.has(raw.from) || !nodes.has(raw.to)) {
      coverage[raw.type] = 'partial'
      continue
    }
    edges.push({
      from: raw.from,
      to: raw.to,
      type: raw.type,
      id: String(edges.length + 1),
      evidence: typeof raw.evidence === 'string' ? raw.evidence : '',
      label: typeof raw.label === 'string' ? raw.label : '',
    })
  }
  const id = crypto.randomUUID()
  const items = [...nodes.values()].sort((a, b) => a.label.localeCompare(b.label) || a.id.localeCompare(b.id))
  const about = ['generated_at', 'producer', 'commit'].filter((key) => typeof input[key] === 'string')
  const session: Session = {
    id,
    version: 1,
    follows: false,
    name: file.name,
    audit: 'preview',
    meta: {
      ...Object.fromEntries(about.map((key) => [key, input[key]])),
      project: input.project,
      revision: id,
      nodes: items.length,
      edges: edges.length,
      kinds: [...new Set(edges.map((e) => e.type))].sort(),
      coverage,
      planned: items.filter((n) => n.planned).length,
      droppedEdges: input.edges.length - edges.length,
      missingParents,
    },
  }
  const parents = [new Set<string>(), new Set<string>()]
  for (const item of items)
    if (item.parent) {
      if (!item.planned) parents[0].add(item.parent)
      parents[1].add(item.parent)
    }
  function run(q: Query) {
    const a = empty()
    const visible = (n: SymbolNode) => !n.planned || q.planned
    const get = (id: string) => ({ ...nodes.get(id)!, children: parents[Number(!!q.planned)].has(id) })
    const id = q.id || ''
    const offset = Number(q.after) || 0
    const slice = <T>(rows: T[]) => {
      if (rows.length > offset + 50) a.more = String(offset + 50)
      return rows.slice(offset, offset + 50)
    }
    if (q.op === 'search' || q.op === 'children' || q.op === 'entry') {
      const term = q.text?.trim().toLowerCase() ?? ''
      const filtered = items.filter(
        (n) =>
          visible(n) &&
          (q.op === 'children'
            ? (n.parent || '') === id
            : q.op === 'entry'
              ? n.tags?.includes('entry')
              : [n.label, n.id, n.file, ...(n.tags || [])].some((v) => v?.toLowerCase().includes(term)))
      )
      if (q.op === 'search') {
        const score = (n: SymbolNode) =>
          n.label.toLowerCase() === term ? 0 : n.label.toLowerCase().startsWith(term) ? 1 : 2
        filtered.sort((x, y) => score(x) - score(y))
      }
      a.nodes = slice(filtered).map((n) => get(n.id))
      return a
    }
    if (q.op === 'structure') {
      if (id && (!nodes.has(id) || !visible(nodes.get(id)!))) throw Error(unavailable)
      return structure(items.filter(visible), get, id, slice, a)
    }
    const whole = (q.op === 'focus' || q.op === 'full') && !id
    if (!whole && (!nodes.has(id) || !visible(nodes.get(id)!))) throw Error(unavailable)
    if (q.op === 'detail') {
      a.nodes = [get(id)]
      return a
    }
    if (q.op === 'parents') {
      let next = q.after || id
      while (next && a.nodes.length < 50) {
        const n = get(next)
        a.nodes.push(n)
        next = n.parent || ''
      }
      a.more = next
      return a
    }
    const valid = edges.filter(
      (e) =>
        visible(nodes.get(e.from)!) &&
        visible(nodes.get(e.to)!) &&
        (!q.kinds?.length || q.kinds.includes(e.type)) &&
        (!q.exact || e.evidence === 'exact')
    )
    if (q.op === 'neighbors') {
      const incoming = q.direction === 'in'
      a.edges = slice(valid.filter((e) => (incoming ? e.to : e.from) === id))
      a.nodes = a.edges.map((e) => get(incoming ? e.from : e.to))
      return a
    }
    const enclose = () => {
      const enclosing = new Set<string>()
      for (const { parent } of a.nodes)
        for (let at = parent; at && !enclosing.has(at); at = nodes.get(at)!.parent) enclosing.add(at)
      a.areas = Array.from(enclosing, get)
      return a
    }
    const scope = { all: items.filter(visible), get, edges: valid }
    if (q.op === 'full') return Object.assign(a, full(scope, q))
    if (whole || (q.op === 'focus' && isContainer(get(id)))) {
      Object.assign(a, overview(scope, q))
      return enclose()
    }
    if (q.op === 'trace') {
      if (!nodes.has(q.target!) || !visible(nodes.get(q.target!)!)) throw Error(unavailable)
      Object.assign(a, trace(scope, id, q.target!, q.depth))
      return enclose()
    }
    if (q.op === 'impact') {
      Object.assign(a, impact(scope, q))
      return enclose()
    }
    const queue = [id]
    const seen = new Set<string>()
    a.distances[id] = 0
    a.nodes.push(get(id))
    outer: for (const here of queue) {
      if (a.distances[here] >= (q.depth || 1)) continue
      for (const e of valid) {
        const next =
          e.from === here && q.direction !== 'in' ? e.to : e.to === here && q.direction !== 'out' ? e.from : null
        if (!next || seen.has(e.id)) continue
        if (a.nodes.length >= 120 || a.edges.length >= 240) {
          a.partial = true
          break outer
        }
        seen.add(e.id)
        a.edges.push(e)
        if (!Object.hasOwn(a.distances, next)) {
          a.distances[next] = a.distances[here] + 1
          queue.push(next)
          a.nodes.push(get(next))
        }
      }
    }
    return enclose()
  }
  return { session, query: async (q) => run(q) }
}
