import type { Answer, SymbolNode } from './model'

export type ColorMode = 'role' | 'file'
const palette = ['blue', 'mint', 'violet', 'amber', 'rose', 'cyan', 'orange', 'lime', 'pink'] as const
type Tone = (typeof palette)[number] | 'slate'
export type Route = {
  rank: number
  role: string
  tone: Tone
  key: string
  label: string
}

function reachable(graph: Answer, root: string, reverse: boolean) {
  const links = new Map<string, string[]>()
  for (const { from, to } of graph.edges) {
    const [a, b] = reverse ? [to, from] : [from, to]
    if (!links.has(a)) links.set(a, [])
    links.get(a)!.push(b)
  }
  const seen = new Set([root])
  for (const id of seen) {
    for (const next of links.get(id) ?? []) seen.add(next)
  }
  return seen
}

function fileTone(file: string, taken: Set<Tone>) {
  let slot = 0
  for (const char of file) slot = (31 * slot + char.charCodeAt(0)) % palette.length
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
    const tone = fileTone(file, used)
    colors.set(file, tone)
    used.add(tone)
  }
  return colors
}

export function routeColors(graph: Answer, root: string, mode: ColorMode) {
  const incoming = reachable(graph, root, true)
  const outgoing = reachable(graph, root, false)
  const trace = graph.path
  const files = mode === 'file' ? fileColors(graph.nodes) : new Map<string, Tone>()
  const routes = new Map<string, Route>()
  for (const node of graph.nodes) {
    const id = node.id
    const before = incoming.has(id)
    const after = outgoing.has(id)
    const distance = graph.distances[id] ?? 1
    const rank = trace.length ? trace.indexOf(id) : id === root ? 0 : before ? -distance : distance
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
    routes.set(id, { role, rank, key, label, tone })
  }
  return routes
}

export function linkTone(source: Route, target: Route, mode: ColorMode) {
  if (mode === 'file') return target.tone
  if (source === target || source.role === 'Cycle' || target.role === 'Cycle') return 'rose'
  if (source.role === 'Start' && target.role === 'Via') return source.tone
  if (target.role === 'End' || source.role === 'Via') return target.tone
  return Math.abs(source.rank) > Math.abs(target.rank) ? source.tone : target.tone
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
    label: duplicate.has(label) ? key.replace(/^file:/, '') : label,
  }))
}
