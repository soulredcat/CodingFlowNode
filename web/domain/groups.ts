import type { Answer, SymbolNode } from './model'
import { pickTone, type Tint, type Tone } from './routes'

export type Grouping = 'named' | 'folder' | 'off'
type Level = { id: string; label: string; type: string }
// Names run from the innermost level outward, because outer levels are merged in last.
export type Folded = { id: string; names: string[]; type: string; symbols: SymbolNode[] }
export type Area = {
  id: string
  names: string[]
  type: string
  total: number
  cards: string[]
  areas: Area[]
}
export type Groups = {
  root: Area
  cards: string[]
  folded: Map<string, Folded>
  owner: Map<string, string>
  hidden: number
}

export const hasNamedGroups = (graph: Answer) => [...graph.nodes, ...graph.areas].some((n) => n.group)

export function titleOf(names: string[], limit = Infinity) {
  const shown = names.toReversed().filter((name, i, all) => name !== all[i - 1])
  if (shown.length > limit) shown.splice(1, shown.length - limit, '…')
  return shown.join(' / ')
}

function hierarchy(graph: Answer, grouping: Grouping) {
  const all = new Map([...graph.areas, ...graph.nodes].map((n) => [n.id, n]))
  const above = (n: SymbolNode) => (n.parent ? all.get(n.parent) : undefined)
  const enclosing = new Set<string>()
  for (const node of graph.nodes) {
    for (let at = above(node); at && !enclosing.has(at.id); at = above(at)) enclosing.add(at.id)
  }
  // List the levels around a symbol from the outside in. The nearest named group replaces the folders above it.
  return (node: SymbolNode) => {
    const levels: Level[] = []
    if (grouping === 'off') return levels
    let at: SymbolNode | undefined = node
    while (at) {
      if (at !== node || enclosing.has(at.id)) levels.push({ id: at.id, label: at.label, type: at.type })
      if (grouping === 'named' && at.group) {
        const parts = at.group.split('/').map((part) => part.trim())
        for (let end = parts.length; end; end--)
          levels.push({ id: 'group:' + parts.slice(0, end).join('/'), label: parts[end - 1], type: 'group' })
        break
      }
      const next = above(at)
      if (at.parent && !next) levels.push({ id: 'above:' + at.parent, label: '…', type: 'folder' })
      at = next
    }
    return levels.reverse()
  }
}

export function group(graph: Answer, grouping: Grouping, closed: ReadonlySet<string>, limit: number): Groups {
  const levelsOf = hierarchy(graph, grouping)
  const create = ({ id, label, type }: Level): Area => ({
    id,
    names: [label],
    type,
    total: 0,
    cards: [],
    areas: [],
  })
  const root = create({ id: '', label: '', type: '' })
  const areas = new Map<string, Area>([['', root]])
  const folded = new Map<string, Folded>()
  const owner = new Map<string, string>()
  const cards = new Set<string>()
  let hidden = 0
  for (const node of graph.nodes) {
    const levels = levelsOf(node)
    const stop = levels.findIndex(({ id }) => closed.has(id))
    const card = stop < 0 ? node.id : 'fold:' + levels[stop].id
    const known = cards.has(card)
    if (!known && cards.size >= limit) {
      hidden++
      continue
    }
    cards.add(card)
    owner.set(node.id, card)
    let area = root
    for (const level of stop < 0 ? levels : levels.slice(0, stop)) {
      let next = areas.get(level.id)
      if (!next) {
        next = create(level)
        areas.set(level.id, next)
        area.areas.push(next)
      }
      area = next
      area.total++
    }
    if (!known) area.cards.push(card)
    if (stop < 0) continue
    const { id, label, type } = levels[stop]
    if (!known) folded.set(card, { id, names: [label], type, symbols: [] })
    folded.get(card)!.symbols.push(node)
  }

  // Merge levels that only wrap one other level. Children are always created after their parent.
  for (const area of [...areas.values()].reverse()) {
    area.areas = area.areas.filter((child) => {
      const only = child.areas.length || child.cards.length !== 1 ? undefined : folded.get(child.cards[0])
      if (!only) return true
      only.names.push(...child.names)
      if (child.type === 'group') only.type = child.type
      area.cards.push(child.cards[0])
      return false
    })
    const [child] = area.areas
    if (area === root || area.cards.length || area.areas.length !== 1) continue
    child.names.push(...area.names)
    if (area.type === 'group') child.type = area.type
    Object.assign(area, child)
  }
  return { root, cards: [...cards], folded, owner, hidden }
}

// Give each main group its own color and let its subgroups inherit it. Folding never changes a color,
// and the memory keeps a group in the same color while moving through the map.
export type TintMemory = { tones: Map<string, Tone>; places: Map<string, string[]> }

export function tintGroups(graph: Answer, grouping: Grouping, { tones, places }: TintMemory) {
  type Branch = { level?: Level; children: Map<string, Branch>; symbols: string[] }
  const levelsOf = hierarchy(graph, grouping)
  const trunk: Branch = { children: new Map(), symbols: [] }
  for (const node of graph.nodes) {
    let branch = trunk
    for (const level of levelsOf(node)) {
      if (!branch.children.has(level.id))
        branch.children.set(level.id, { level, children: new Map(), symbols: [] })
      branch = branch.children.get(level.id)!
    }
    branch.symbols.push(node.id)
  }
  const levels = new Map<string, Tint>()
  const symbols = new Map<string, Tint>()
  const placeOf = (parent: string, key: string) => {
    if (!places.has(parent)) places.set(parent, [])
    const known = places.get(parent)!
    return known.includes(key) ? known.indexOf(key) : known.push(key) - 1
  }
  const queue: { branch: Branch; tint?: Tint; reach: number }[] = [{ branch: trunk, reach: 1 }]
  for (const { branch, tint, reach } of queue) {
    if (tint) {
      if (branch.level) levels.set(branch.level.id, tint)
      for (const id of branch.symbols) symbols.set(id, tint)
    }
    const children = [...branch.children.values()]
    const [only] = children
    // A single folder around everything says nothing, so color the parts inside it instead.
    if (!tint && children.length === 1 && only.level!.type !== 'group' && only.children.size) {
      queue.push({ branch: only, reach })
      continue
    }
    for (const child of children) {
      const { id: key, label } = child.level!
      if (!tint) {
        if (!tones.has(key)) tones.set(key, pickTone(key, new Set(tones.values())))
        queue.push({ branch: child, tint: { tone: tones.get(key)!, shift: 0, key, label }, reach })
        continue
      }
      // Deeper levels turn the hue less, so a group never drifts into the color of another one.
      const turn = [0, 22, -22, 44, -44][placeOf(branch.level!.id, key) % 5] * reach
      queue.push({ branch: child, tint: { ...tint, shift: tint.shift + turn }, reach: reach / 2 })
    }
  }
  return { levels, symbols }
}

// List the levels around one symbol that are currently folded.
export function closedAround(graph: Answer, grouping: Grouping, closed: ReadonlySet<string>, id: string) {
  const node = graph.nodes.find((n) => n.id === id)
  if (!node || !closed.size) return []
  return hierarchy(
    graph,
    grouping
  )(node)
    .map((level) => level.id)
    .filter((level) => closed.has(level))
}

// Every symbol a named group stands for, however the levels around it are merged or drawn.
export function groupMembers(graph: Answer, id: string) {
  const levelsOf = hierarchy(graph, 'named')
  return [...graph.areas, ...graph.nodes].filter((node) => levelsOf(node).some((level) => level.id === id))
}

export function areaIds(root: Area) {
  const found = [...root.areas]
  for (const area of found) found.push(...area.areas)
  return found.map(({ id }) => id)
}
