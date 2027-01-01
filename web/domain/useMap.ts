import { useEffect, useState, useMemo, useRef } from 'react'
import {
  empty,
  type Answer,
  type ProjectSource,
  type Query,
  type Source,
  type Session,
  type SymbolNode,
} from './model'
import { useFresh, useRepair } from './versions'
import { closedAround, hasNamedGroups, tintGroups, type Grouping, type TintMemory } from './groups'
import { routeColors, type ColorMode, type Route } from './routes'
import { remainders, unpack } from './full'
import { flowOf } from '../../desktop/bridge/map/flow.mjs'
import { waysBack, type Upstream } from './impact'
import { keyOf, useWork, type Page, type Section } from './work'

export function usePage(source: Source, query?: Query) {
  const key = JSON.stringify(query)
  const [state, set] = useState({ key: '', data: empty(), busy: false, error: '', loaded: false })
  const controller = useRef<AbortController | null>(null)
  async function run(after = '') {
    controller.current?.abort()
    const ctrl = new AbortController()
    controller.current = ctrl
    const load = async (after: string) => unpack(await source({ ...JSON.parse(key!), after }, ctrl.signal))
    const join = (a: Answer, b: Answer): Answer => ({
      ...b,
      nodes: a.nodes.concat(b.nodes),
      edges: a.edges.concat(b.edges),
      areas: [...new Map([...a.areas, ...b.areas].map((n) => [n.id, n])).values()],
      distances: { ...a.distances, ...b.distances },
      partial: a.partial || b.partial,
      reach: b.reach && { ...b.reach, counts: { ...a.reach?.counts, ...b.reach.counts } },
    })
    // A new version of the file replaces the answer once it is complete. Until then the last one stays.
    const last = !after && state.key === key && state.loaded ? state.data : undefined
    if (!last) set((s) => ({ key, data: after ? s.data : empty(), busy: true, error: '', loaded: !!after }))
    try {
      let page = await load(after)
      while (last && page.more && page.nodes.length < last.nodes.length) page = join(page, await load(page.more))
      if (ctrl.signal.aborted) return
      set((s) => ({ key, busy: false, error: '', data: after ? join(s.data, page) : page, loaded: true }))
    } catch (e) {
      const error = e instanceof Error ? e.message : 'Query failed.'
      if (!ctrl.signal.aborted) set((s) => ({ ...s, key, busy: false, error, loaded: !!after }))
    }
  }
  useEffect(() => {
    if (key) void run()
    return () => controller.current?.abort()
  }, [key, source])
  const current = state.key === key ? state : { key, data: empty(), error: '', busy: !!key, loaded: false }
  return {
    ...current,
    more: () => run(current.data.more),
    cancel: () => {
      controller.current?.abort()
      set((s) => ({ ...s, busy: false, error: 'Search stopped.' }))
    },
  }
}
export type View = {
  // The other tabs show a page and one of its entries. The map keeps its place meanwhile.
  page: Page
  entry: string
  // Limits the project mode to one part of the map.
  part: string
  id: string
  target: string
  inspect: string
  // The project view and the full map show many symbols and need none of their own.
  mode: 'focus' | 'impact' | 'trace' | 'project' | 'full'
  direction: 'in' | 'out' | 'both'
  // Zero stands for any distance.
  depth: number
  kinds: string[]
  exact: boolean
  planned: boolean
  table: boolean
}
export function useMap(session: Session, source: Source, file?: ProjectSource) {
  const meta = session.meta
  const work = useWork(source, file)
  const flow = useMemo(() => flowOf(meta.kinds), [meta.kinds.join('\n')])
  const initial: View = {
    // A project can have a plan before it has any code.
    page: !meta.nodes && work.project ? 'overview' : '',
    entry: '',
    part: '',
    id: '',
    inspect: '',
    target: '',
    mode: 'focus',
    direction: 'both',
    depth: 1,
    kinds: meta.producer === 'SCIP' ? [] : flow,
    planned: false,
    exact: false,
    table: false,
  }
  const [history, setHistory] = useState({ position: 0, views: [initial] })
  const view = history.views[history.position]
  const [pinned, setPinned] = useState<SymbolNode[]>([])
  // Whether the keyboard was used to open the next map, so it can continue there.
  const keyed = useRef(false)
  const [overlay, setOverlay] = useState<'search' | 'trace' | 'filters' | 'file' | 'licenses' | ''>('')
  const [inspector, showInspector] = useState(window.innerWidth >= 880)
  const [tree, showTree] = useState(window.innerWidth >= 1024)
  const update = (patch: Partial<View>, replace = false) => {
    setHistory(({ position, views }) => {
      const current = { ...views[position], ...patch }
      // Choosing what is already shown does not add another step to go back through.
      if (JSON.stringify(current) === JSON.stringify(views[position])) return { position, views }
      const next = views
        .slice(0, position + (replace ? 0 : 1))
        .concat(current, ...(replace ? views.slice(position + 1) : []))
        .slice(-100)
      return { position: replace ? position : next.length - 1, views: next }
    })
    setOverlay('')
  }
  const move = (delta: number) =>
    setHistory((h) => ({ ...h, position: Math.max(0, Math.min(h.views.length - 1, h.position + delta)) }))
  // What happens on its own does not leave the project mode.
  const pageAfter = (replace: boolean) => (replace ? view.page : '')
  const focus = (id: string, replace = false) => {
    update(
      { page: pageAfter(replace), id, mode: 'focus', target: '', inspect: '', depth: 1, direction: 'both' },
      replace
    )
    showInspector(window.innerWidth >= 880 || !replace)
    if (window.innerWidth < 1100) showTree(false)
  }
  const showProject = (replace = false) => {
    update(
      { page: pageAfter(replace), id: '', mode: 'project', target: '', inspect: '', depth: 1, direction: 'both' },
      replace
    )
    if (window.innerWidth < 1100) showTree(false)
  }
  const showFull = (id = '') => {
    update({ page: '', id, mode: 'full', target: '', inspect: '', table: false, depth: 1, direction: 'both' })
    if (window.innerWidth < 1100) showTree(false)
  }
  // Leave the full map for the selected symbol, or else for the last other view.
  const showMap = () => {
    if (view.mode !== 'full') return update({ table: false }, true)
    const last = history.views.slice(0, history.position).findLast(({ mode }) => mode !== 'full')
    if (view.inspect) focus(view.inspect)
    else if (last) update({ ...last, table: false })
    else showProject()
  }
  const entries = usePage(source, { op: 'entry', planned: view.planned })
  const roots = usePage(source, { op: 'children', planned: view.planned })
  const entry = entries.data.nodes[0]?.id
  const filled = roots.data.nodes.length > 0
  useEffect(() => {
    if (view.id || view.mode !== 'focus' || entries.busy) return
    if (entry) focus(entry, true)
    else if (filled) showProject(true)
  }, [entry, filled, view.id, entries.busy])
  const { id, kinds, planned, exact, depth, target, direction, mode } = view
  const detail = usePage(source, id ? { op: 'detail', id, planned } : undefined)
  const symbol = detail.data.nodes[0]
  const result = usePage(
    source,
    mode === 'full'
      ? { op: 'full', id, kinds, planned, exact }
      : mode === 'project' || mode === 'focus'
        ? id || mode === 'project'
          ? { op: 'focus', id, kinds, planned, exact, depth, direction }
          : undefined
        : mode === 'trace'
          ? { op: 'trace', id, kinds, planned, exact, target }
          : { op: 'impact', id, kinds, planned, exact, depth }
  )
  const graph = result.data
  const fresh = useFresh(source, result.key, result.loaded, graph)
  const lost = useRepair({ source, view, graph, symbol, pinned, setPinned, update, showProject })
  // The project mode opens where it was left.
  const lastPage =
    history.views
      .slice(0, history.position + 1)
      .findLast(({ page }) => page && !['structure', 'todo'].includes(page))?.page ?? 'overview'
  const openEntry = (section: Section, id: string, stay = false) => {
    update({ page: stay ? view.page : section, entry: keyOf(section, id) }, stay && !!view.page)
    showInspector(true)
  }
  const [chosenGrouping, setGrouping] = useState<Grouping>('named')
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set())
  const named = useMemo(() => hasNamedGroups(graph), [graph])
  const grouping = chosenGrouping === 'named' && !named ? 'folder' : chosenGrouping
  const memory = useRef<TintMemory>({ tones: new Map(), places: new Map() })
  const tints = useMemo(() => {
    // A part that only shows how much did not fit still gets its color.
    const nodes = [...graph.nodes, ...remainders(graph)]
    return tintGroups({ ...graph, nodes }, grouping, memory.current)
  }, [graph, grouping])
  const [chosenColor, setColorBy] = useState<ColorMode>('role')
  const colorBy = chosenColor === 'group' && grouping === 'off' ? 'role' : chosenColor
  const routes = useMemo(
    () => (view.mode === 'full' ? new Map<string, Route>() : routeColors(graph, view.id, colorBy, tints.symbols)),
    [graph, view.id, view.mode, colorBy, tints]
  )
  const ways = useMemo((): Upstream => (graph.reach ? waysBack(graph) : new Map()), [graph])
  // Moving to another symbol opens the groups around it. Other folded groups stay folded.
  const revealed = useRef('')
  useEffect(() => {
    if (!view.id || revealed.current === view.id || !graph.nodes.some((n) => n.id === view.id)) return
    revealed.current = view.id
    const around = closedAround(graph, grouping, closed, view.id)
    if (around.length) setClosed(new Set([...closed].filter((level) => !around.includes(level))))
  }, [graph, view.id])
  const impact = (start: string) =>
    update({
      page: '',
      id: start,
      mode: 'impact',
      depth: 0,
      direction: 'in',
      kinds: flow.length ? flow : ['calls'],
      inspect: '',
      target: '',
      table: true,
    })
  const trace = (destination: string) =>
    update({ page: '', mode: 'trace', target: destination, inspect: '', table: false })
  // The direct links from one part to another.
  const showBetween = (from: string, to: string) =>
    update({ page: '', id: from, target: to, mode: 'trace', kinds: [], exact: false, inspect: '', table: false })
  const isPartial = (kinds.length ? kinds : meta.kinds).some((kind) => meta.coverage[kind] !== 'full')
  const pin = (n: SymbolNode) =>
    setPinned((p) => (p.some((v) => v.id === n.id) ? p.filter((v) => v.id !== n.id) : [...p, n]))
  const changeScope = () => {
    const mode = view.mode === 'full' ? 'full' : 'focus'
    update({ page: '', planned: !planned, id: '', target: '', inspect: '', mode, depth: 1, direction: 'both' })
  }
  // On the full map a symbol is selected in place. Everywhere else it becomes the focus.
  const open = (id: string) => {
    const here = [...graph.nodes, ...graph.areas].some((n) => n.id === id)
    // The full map flies there, and going back returns to the previous place.
    if (view.mode === 'full' && !view.table && here) update({ page: '', inspect: id }, view.inspect === id)
    else focus(id)
  }
  return {
    source,
    session,
    keyed,
    meta,
    history,
    view,
    update,
    move,
    focus,
    showProject,
    showFull,
    showMap,
    open,
    trace,
    showBetween,
    impact,
    changeScope,
    roots,
    entries,
    symbol,
    result,
    graph,
    fresh,
    lost,
    work,
    flow,
    lastPage,
    openEntry,
    ways,
    routes,
    colorBy,
    setColorBy,
    tints,
    named,
    grouping,
    setGrouping,
    closed,
    setClosed,
    isPartial,
    overlay,
    setOverlay,
    tree,
    showTree,
    inspector,
    showInspector,
    pin,
    pinned,
  }
}
export type MapState = ReturnType<typeof useMap>
