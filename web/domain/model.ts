export type SymbolNode = {
  id: string
  label: string
  type: string
  parent?: string | null
  children?: boolean
  file?: string
  line?: number
  tags?: string[]
  planned?: boolean
  summary?: string
  signature?: string
  status?: string
  group?: string | null
}
export type Relation = {
  id: string
  from: string
  to: string
  type: string
  evidence?: string
  label?: string
  // Number of recorded relations that an overview shows as one.
  count?: number
}
export type Meta = {
  project: string
  revision: string
  nodes: number
  edges: number
  kinds: string[]
  coverage: Record<string, string>
  planned: number
  generated_at?: string
  droppedEdges: number
  missingParents: number
  producer?: string
}
export type Query = {
  op:
    | 'search'
    | 'children'
    | 'entry'
    | 'detail'
    | 'neighbors'
    | 'focus'
    | 'full'
    | 'impact'
    | 'trace'
    | 'parents'
    | 'structure'
  id?: string
  planned?: boolean
  exact?: boolean
  text?: string
  after?: string
  direction?: 'in' | 'out' | 'both'
  // Steps to follow. An impact without a number follows all of them.
  depth?: number
  target?: string
  kinds?: string[]
}
export type Answer = {
  nodes: SymbolNode[]
  edges: Relation[]
  partial: boolean
  path: string[]
  areas: SymbolNode[]
  more: string
  distances: Record<string, number>
  overview?: boolean
  idle?: number
  // A full map lists the symbols that hold others first and packs its links as numbers:
  // the places of both ends, the kind, the evidence and the number of recorded relations.
  links?: [number, number, number, number, number][]
  kinds?: string[]
  holders?: number
  // Symbols that did not fit, counted on the one around them.
  hidden?: Record<string, number>
  // All callers of an impact, the distance of the last one, and how many share each distance of this page.
  reach?: { total: number; furthest: number; counts: Record<string, number> }
  // The folders, files and other symbols inside each part of a structure.
  inside?: Record<string, [number, number, number]>
}
export type Session = {
  id: string
  // Whether the map changes together with its file.
  follows: boolean
  // Counts the versions of the file since it was opened. The time belongs to the last change.
  version: number
  updated?: number
  name: string
  meta: Meta
  audit: 'checking' | 'verified' | 'preview'
  sharing?: boolean
}
// The project file next to the map. Its text is checked where it is shown.
export type ProjectSource = {
  name: string
  text?: string
  error?: string
  updated?: number
  // How an agent starts the tools for this file.
  setup?: { command: string; args: string[] }
  // Whether this account could change CodingFlowNode itself, and its files that are not as they were installed.
  engine?: { locked: boolean; changed?: string[] }
}
export type SessionEvent = { map: Session | null; project?: ProjectSource; error?: string; loading?: boolean }
// What both readers answer when a symbol is missing or hidden.
export const unavailable = 'Symbol unavailable in this scope.'
export type Source = (q: Query, signal?: AbortSignal) => Promise<Answer>
export interface Desktop {
  subscribe(fn: (e: SessionEvent | { project: ProjectSource }) => void): () => void
  open(): Promise<void>
  drop(file: File): Promise<void>
  close(): Promise<void>
  share(id: string): Promise<void>
  query(id: string, q: Query, ticket: string): Promise<Answer>
  cancel(id: string, ticket: string): Promise<void>
}
declare global {
  interface Window {
    desktop?: Desktop
  }
}
export const empty = (): Answer => ({
  nodes: [],
  edges: [],
  more: '',
  partial: false,
  path: [],
  areas: [],
  distances: Object.create(null),
})
// Folders, files and classes stand for what they hold. A function with inner functions is still a function.
export const isContainer = (n: SymbolNode) => !!n.children && n.type !== 'function' && n.type !== 'method'
export const weigh = (edges: Relation[]) => edges.reduce((sum, e) => sum + (e.count ?? 1), 0)
export const plural = (count: number, word: string, many = word + 's') =>
  count.toLocaleString() + ' ' + (count === 1 ? word : many)
export const locationOf = (n: SymbolNode) => [n.file, n.line].filter(Boolean).join(':') || n.type

export const nativeSource =
  (id: string): Source =>
  async (q, signal) => {
    const ticket = crypto.randomUUID()
    const cancel = () => void window.desktop!.cancel(id, ticket)
    signal?.throwIfAborted()
    signal?.addEventListener('abort', cancel, { once: true })
    try {
      return await window.desktop!.query(id, q, ticket)
    } catch (error) {
      // Electron puts the name of its channel in front.
      throw Error(String((error as Error).message).replace(/^Error invoking [^:]*: (?:Error: )?/, ''))
    } finally {
      signal?.removeEventListener('abort', cancel)
    }
  }
function follow(edges: Relation[]) {
  const next = new Map<string, string[]>()
  for (const { from, to } of edges) {
    const list = next.get(from)
    if (list) list.push(to)
    else next.set(from, [to])
  }
  return next
}
// A short cycle in the shown links, or nothing. It starts with the given symbol where possible. Reads every link
// only once or twice, also in a large result.
export function findCycle({ edges }: Answer, first: string) {
  const next = follow(edges)
  const state = new Map<string, 'open' | 'done'>()
  const close = (from: string, to: string) => {
    const before = new Map<string, string>()
    const queue = [to]
    for (const at of queue) {
      if (at === from) break
      for (const id of next.get(at) ?? [])
        if (id !== to && !before.has(id)) {
          before.set(id, at)
          queue.push(id)
        }
    }
    const cycle = [from]
    for (let at = from; at !== to; at = before.get(at)!) cycle.push(before.get(at)!)
    cycle.reverse()
    const start = Math.max(0, cycle.indexOf(first))
    return [...cycle.slice(start), ...cycle.slice(0, start + 1)]
  }
  for (const start of next.keys()) {
    if (state.has(start)) continue
    const route = [{ id: start, ahead: next.get(start)!.values() }]
    state.set(start, 'open')
    while (route.length) {
      const { id, ahead } = route.at(-1)!
      const { value: to } = ahead.next()
      if (to === undefined) {
        state.set(id, 'done')
        route.pop()
      } else if (state.get(to) === 'open') return close(id, to)
      else if (!state.has(to)) {
        state.set(to, 'open')
        route.push({ id: to, ahead: (next.get(to) ?? []).values() })
      }
    }
  }
  return []
}
export function proof(edges: Relation[]): 'Recorded' | 'Unspecified' | 'Inferred' {
  if (edges.some((e) => e.evidence === 'inferred')) return 'Inferred'
  if (!edges.length || edges.some((e) => e.evidence !== 'exact')) return 'Unspecified'
  return 'Recorded'
}
