import { useEffect, useMemo, useRef, useState } from 'react'
import { parse, sections } from '../../desktop/bridge/project/schema.mjs'
import type { Entry, Project, Section } from '../../desktop/bridge/project/schema.mjs'
import { kept } from '../../desktop/bridge/ratings/format.mjs'
import { links, symbolsOf } from '../../desktop/bridge/project/rules.mjs'
import { unavailable, type ProjectSource, type Relation, type Source } from './model'

export type { Entry, Project, Section }
// The tabs beside the map, and the pages of the project tab.
export type Page = '' | 'structure' | 'todo' | 'overview' | Section
// Pages with a tab of their own.
export const isApart = (page: Page) => ['structure', 'todo', ...kept].includes(page)
export const parts = Object.keys(sections) as Section[]
export const keyOf = (section: Section, id: string) => section + ' ' + id
export const splitKey = (key: string) => {
  const at = key.indexOf(' ')
  return [key.slice(0, at) as Section, key.slice(at + 1)] as const
}

// Where a symbol of the project file is on the map, together with everything around it.
export type Found = { label: string; missing: boolean; around: string[] }
// Work in progress and open issues at a symbol, or somewhere inside it.
export type Mark = { tasks: Entry[]; issues: Entry[] }
export type Boundary = { state: 'kept' | 'broken' | 'missing' | 'unknown'; links: Relation[] }

const LOOKUPS = 400
const cache = new WeakMap<Source, Map<string, Promise<Found>>>()

function look(source: Source, id: string): Promise<Found> {
  let known = cache.get(source)
  if (!known) cache.set(source, (known = new Map()))
  let found = known.get(id)
  if (!found) {
    found = source({ op: 'parents', id, planned: true }).then(
      ({ nodes: [own, ...around] }) => ({ label: own.label, missing: false, around: around.map((n) => n.id) }),
      (error: Error) => {
        // Any other problem says nothing about the symbol, so it may be asked again.
        if (!error.message.includes(unavailable)) known.delete(id)
        return { label: id, missing: true, around: [] }
      }
    )
    known.set(id, found)
  }
  return found
}

function useSymbols(source: Source, ids: string[]) {
  const [found, setFound] = useState<ReadonlyMap<string, Found>>(new Map())
  const key = ids.join('\n')
  useEffect(() => {
    let left = false
    async function run() {
      const next = new Map<string, Found>()
      for (const id of ids) {
        next.set(id, await look(source, id))
        if (left) return
      }
      setFound(next)
    }
    void run()
    return () => {
      left = true
    }
  }, [source, key])
  return found
}

// Whether the links of the map respect the boundaries of the project.
function useBoundaries(source: Source, project?: Project) {
  const [checked, setChecked] = useState<ReadonlyMap<string, Boundary>>(new Map())
  const rules = project?.list('architecture').filter(({ from, to }) => from && to) ?? []
  const key = JSON.stringify(rules.map(({ id, from, to }) => [id, from, to]))
  useEffect(() => {
    let left = false
    async function test({ from, to }: Entry): Promise<Boundary> {
      const ends = [await look(source, from!), await look(source, to!)]
      if (ends.some((end) => end.missing)) return { state: 'missing', links: [] }
      try {
        const { path, edges, partial } = await source({
          op: 'trace',
          id: from,
          target: to,
          depth: 1,
          planned: true,
        })
        if (path.length) return { state: 'broken', links: edges }
        return { state: partial ? 'unknown' : 'kept', links: [] }
      } catch {
        return { state: 'unknown', links: [] }
      }
    }
    async function run() {
      const next = new Map<string, Boundary>()
      for (const rule of rules.slice(0, 100)) {
        next.set(rule.id, await test(rule))
        if (left) return
      }
      setChecked(next)
    }
    void run()
    return () => {
      left = true
    }
  }, [source, key])
  return checked
}

// The entries that the last version of the file added or changed. They stand out for a moment.
function useChanged(project?: Project) {
  const [changed, setChanged] = useState<ReadonlySet<string>>(new Set())
  const last = useRef<Map<string, string>>(undefined)
  useEffect(() => {
    if (!project) return
    const now = new Map(
      parts.flatMap((part) => project.list(part).map((entry) => [keyOf(part, entry.id), JSON.stringify(entry)]))
    )
    const before = last.current
    last.current = now
    if (before) setChanged(new Set([...now].filter(([key, text]) => before.get(key) !== text).map(([key]) => key)))
  }, [project])
  useEffect(() => {
    if (!changed.size) return
    const timer = setTimeout(() => setChanged(new Set()), 6000)
    return () => clearTimeout(timer)
  }, [changed])
  return changed
}

export type Part = { id: string; label: string }

// The largest parts of the map that the project names, such as the apps of a repository. A folder that holds all of
// them says nothing, so the levels that they have in common are skipped.
function partsOf(project: Project | undefined, symbols: ReadonlyMap<string, Found>) {
  const chains = new Map<string, string[]>()
  for (const [id, { missing, around }] of symbols) if (!missing) chains.set(id, [...around].reverse().concat(id))
  const all = [...chains.values()]
  let level = 0
  while (all.length > 1 && all.every((chain) => chain.length > level + 1 && chain[level] === all[0][level]))
    level++
  const partOf = new Map([...chains].map(([id, chain]) => [id, chain[Math.min(level, chain.length - 1)]]))
  const parts: Part[] = [...new Set(partOf.values())]
    .sort()
    .map((id) => ({ id, label: symbols.get(id)?.label ?? id }))
  // Whether an entry concerns a part. What names no symbol itself follows its tasks. Rules, decisions
  // and the like that name nothing at all concern every part.
  function within(part: string, section: Section, entry: Entry): boolean {
    const own = symbolsOf(section, entry)
    if (own.length) return own.some((id) => partOf.get(id) === part)
    const tasks = [...(entry.tasks ?? []), section === 'tasks' && entry.parent]
    const named = tasks.map((id) => id && project?.get('tasks', id)).filter((task) => !!task) as Entry[]
    if (named.length) return named.some((task) => within(part, 'tasks', task))
    return !['tasks', 'issues', 'evidence'].includes(section)
  }
  return { parts, within }
}

export function useWork(source: Source, file?: ProjectSource) {
  const read = useMemo((): { project?: Project; error?: string } => {
    if (file?.text === undefined) return {}
    try {
      return { project: parse(file.text) }
    } catch (error) {
      return { error: (error as Error).message }
    }
  }, [file?.text])
  // A version that cannot be read leaves the last good one in use.
  const last = useRef<Project>(undefined)
  useEffect(() => {
    if (read.project) last.current = read.project
  }, [read])
  const project = read.project ?? last.current
  const changed = useChanged(project)

  const open = useMemo(
    () => ({
      tasks: project?.list('tasks').filter((task) => ['doing', 'review', 'blocked'].includes(task.status!)) ?? [],
      issues: project?.list('issues').filter((issue) => issue.status === 'open') ?? [],
    }),
    [project]
  )
  // Open work first, because only that is marked on the map.
  const ids = useMemo(() => {
    const named = parts.flatMap((part) => project?.list(part).flatMap((entry) => symbolsOf(part, entry)) ?? [])
    const work = [...open.tasks, ...open.issues].flatMap((entry) => entry.nodes ?? [])
    return [...new Set([...work, ...named])].slice(0, LOOKUPS)
  }, [project, open])
  const symbols = useSymbols(source, ids)
  const boundaries = useBoundaries(source, project)
  const { parts: areas, within } = useMemo(() => partsOf(project, symbols), [project, symbols])

  const marks = useMemo(() => {
    const marks = new Map<string, Mark>()
    const add = (kind: 'tasks' | 'issues', entry: Entry) => {
      for (const id of entry.nodes ?? []) {
        const found = symbols.get(id)
        if (!found || found.missing) continue
        for (const place of [id, ...found.around]) {
          const mark = marks.get(place) ?? { tasks: [], issues: [] }
          if (!mark[kind].includes(entry)) mark[kind].push(entry)
          marks.set(place, mark)
        }
      }
    }
    for (const task of open.tasks) add('tasks', task)
    for (const issue of open.issues) add('issues', issue)
    return marks
  }, [open, symbols])
  return {
    file,
    project,
    error: read.error ?? file?.error,
    changed,
    symbols,
    boundaries,
    marks,
    open,
    parts: areas,
    within,
    active: open.tasks.filter((task) => task.status === 'doing').length,
  }
}
export type Work = ReturnType<typeof useWork>

// Entries of other parts that name this one.
export function namedBy(project: Project, section: Section, id: string) {
  const found: { section: Section; entry: Entry }[] = []
  for (const part of parts)
    for (const entry of project.list(part))
      for (const link of links(part, entry))
        if (link.section === section && link.id === id) {
          found.push({ section: part, entry })
          break
        }
  return found
}

const units = [
  ['day', 86400],
  ['hour', 3600],
  ['minute', 60],
] as const
const words = new Intl.RelativeTimeFormat('en', { numeric: 'auto' })
export function ago(time: string | number | undefined, now: number) {
  if (!time) return ''
  const seconds = (new Date(time).getTime() - now) / 1000
  for (const [unit, length] of units)
    if (Math.abs(seconds) >= length) return words.format(Math.trunc(seconds / length), unit)
  return 'just now'
}
export function useNow() {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 20000)
    return () => clearInterval(timer)
  }, [])
  // Something may have been written since the last tick.
  return Math.max(now, Date.now())
}
