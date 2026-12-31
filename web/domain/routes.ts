import type { Answer, Relation, SymbolNode } from './model'

export type ColorMode = 'role' | 'file' | 'group'
const palette = ['blue', 'mint', 'violet', 'amber', 'rose', 'cyan', 'orange', 'lime', 'pink'] as const
export type Tone = (typeof palette)[number] | 'slate'
// The shift turns the hue a little, so sibling subgroups differ while keeping the color of their parent.
export type Tint = { tone: Tone; shift: number; key: string; label: string }
export type Route = {
  rank: number
  role: string
  tone: Tone
  key: string
  label: string
}

type Ends = Pick<Relation, 'from' | 'to'>

function reachable(edges: Ends[], root: string, reverse: boolean) {
  const links = new Map<string, string[]>()
  for (const { from, to } of edges) {
    const [a, b] = reverse ? [to, from] : [from, to]
    if (!links.has(a)) links.set(a, [])
    links.get(a)!.push(b)
  }
  const steps = new Map([[root, 0]])
  for (const [id, step] of steps) {
    for (const next of links.get(id) ?? []) if (!steps.has(next)) steps.set(next, step + 1)
  }
  return steps
}

// Columns follow call direction. Symbols off the route sit one step from the card that links to them.
export function columns(ids: string[], edges: Ends[], root: string) {
  const incoming = reachable(edges, root, true)
  const outgoing = reachable(edges, root, false)
  const ranks = new Map<string, number>()
  for (const id of ids) {
    const ahead = outgoing.get(id) ?? Infinity
    const behind = incoming.get(id) ?? Infinity
    if (ahead < Infinity || behind < Infinity) ranks.set(id, ahead <= behind ? ahead : -behind)
  }
  for (const [id, rank] of ranks) {
    for (const { from, to } of edges) {
      if (from === id && !ranks.has(to)) ranks.set(to, rank + 1)
      if (to === id && !ranks.has(from)) ranks.set(from, rank - 1)
    }
  }
  return ranks
}

export function pickTone(name: string, taken: Set<Tone>) {
  let slot = 0
  for (const char of name) slot = (31 * slot + char.charCodeAt(0)) % palette.length
  for (let i = 0; i < palette.length; i++) {
    const tone = palette[(slot + i) % palette.length]
    if (!taken.has(tone)) return tone
  }
  return palette[slot]
}

function fileColors(nodes: SymbolNode[]) {
  const files = [...new Set(nodes.map((node) => node.file).filter((file): file is string => !!file))].sort()
  const used = new Set<Tone>()
  if (nodes.some((n) => !n.file && n.type === 'external')) used.add('amber')
  const colors = new Map<string, Tone>()
  for (const file of files) {
    const tone = pickTone(file, used)
    colors.set(file, tone)
    used.add(tone)
  }
  return colors
}

export function routeColors(graph: Answer, root: string, mode: ColorMode, tints: Map<string, Tint>) {
  const incoming = reachable(graph.edges, root, true)
  const outgoing = reachable(graph.edges, root, false)
  const ranks = columns(
    graph.nodes.map((n) => n.id),
    graph.edges,
    root
  )
  const trace = graph.path
  const files = mode === 'file' ? fileColors(graph.nodes) : new Map<string, Tone>()
  const routes = new Map<string, Route>()
  for (const node of graph.nodes) {
    const id = node.id
    const before = incoming.has(id)
    const after = outgoing.has(id)
    const rank = trace.length ? trace.indexOf(id) : (ranks.get(id) ?? 1)
    let role: string
    let tone: Tone
    if (trace.length > 1) {
      if (rank === 0) [role, tone] = ['Start', 'blue']
      else if (rank === trace.length - 1) [role, tone] = ['End', 'mint']
      else [role, tone] = ['Via', 'violet']
    } else if (id === root) [role, tone] = ['Focus', 'violet']
    else if (before && after) [role, tone] = ['Cycle', 'rose']
    else if (node.type === 'external') [role, tone] = ['External', 'amber']
    else if (before) [role, tone] = ['Incoming', 'blue']
    else if (after) [role, tone] = ['Outgoing', 'mint']
    else [role, tone] = ['Related', 'slate']

    let key = role
    let label = role
    if (mode === 'file') {
      if (node.file) {
        tone = files.get(node.file)!
        key = 'file:' + node.file
        label = node.file.split(/[\\/]/).at(-1) || node.file
      } else {
        const external = node.type === 'external'
        tone = external ? 'amber' : 'slate'
        label = key = external ? 'External' : 'No file'
      }
    }
    if (mode === 'group') {
      const tint = tints.get(id)
      tone = tint?.tone ?? 'slate'
      label = tint?.label ?? 'No group'
      key = tint ? 'area:' + tint.key : label
    }
    routes.set(id, { role, rank, key, label, tone })
  }
  return routes
}

export function linkTone(source: Route, target: Route, mode: ColorMode) {
  if (mode !== 'role') return target.tone
  const looped = ({ role }: Route) => role === 'Cycle' || role === 'Focus'
  if (source === target || (looped(source) && looped(target))) return 'rose'
  if (source.role === 'Start' && target.role === 'Via') return source.tone
  if (target.role === 'End' || source.role === 'Via') return target.tone
  if (target.role === 'External') return target.tone
  if (source.role === 'Related' || target.role === 'Related') return 'slate'
  return source.role === 'Incoming' ? source.tone : target.tone
}

export function legendEntries(routes: Route[]) {
  const entries = new Map<string, Route>()
  for (const route of routes.slice().sort((a, b) => a.rank - b.rank)) {
    entries.set(route.key, route)
  }
  const labels = new Set<string>()
  const duplicate = new Set<string>()
  for (const { label } of entries.values()) {
    if (labels.has(label)) duplicate.add(label)
    labels.add(label)
  }
  return Array.from(entries.values(), ({ key, label, tone }) => ({
    key,
    tone,
    label: duplicate.has(label) ? key.replace(/^(?:file|area):/, '') : label,
  }))
}
