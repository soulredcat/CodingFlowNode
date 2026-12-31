import { useEffect, useRef, useState } from 'react'
import type { SymbolNode } from '../../domain/model'
import type { MapState } from '../../domain/useMap'

export type Inside = [folders: number, files: number, others: number]
export type Level = { nodes: SymbolNode[]; inside: Record<string, Inside>; more: string }
const none: Level = { nodes: [], inside: {}, more: '' }
// The outermost level has no symbol of its own.
export const ROOT = ''
// Folders that open with one click on the button for the next level.
const TOGETHER = 40

// The parts of the map that were opened, one level at a time, so that a large project opens as quickly as a small one.
export function useBranches(m: MapState) {
  const { source } = m
  const { planned, id } = m.view
  const [levels, setLevels] = useState<ReadonlyMap<string, Level>>(new Map())
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set([ROOT]))
  const [error, setError] = useState('')
  const latest = useRef(levels)
  latest.current = levels
  const turn = useRef(0)

  const read = async (at: string, old = none): Promise<Level> => {
    const { nodes, inside, more } = await source({ op: 'structure', id: at, planned, after: old.more })
    return { nodes: old.nodes.concat(nodes), inside: { ...old.inside, ...inside }, more }
  }
  const store = (found: [string, Level][]) => {
    latest.current = new Map([...latest.current, ...found])
    setLevels(latest.current)
  }
  const load = async (at: string) => {
    if (!latest.current.has(at)) store([[at, await read(at)]])
    return latest.current.get(at)!
  }
  const attempt = (work: () => Promise<void>) =>
    work().then(
      () => setError(''),
      () => setError('Could not load every part of the structure. Try again.')
    )

  // A new version of the file replaces what is open. The old one stays in view until everything is there.
  useEffect(() => {
    const now = ++turn.current
    const known = [...latest.current].filter(([at]) => open.has(at))
    void attempt(async () => {
      if (known.length) {
        const found: [string, Level][] = []
        for (const [at, old] of known) {
          let level = await read(at).catch(() => none)
          while (level.more && level.nodes.length < old.nodes.length) level = await read(at, level)
          if (now !== turn.current) return
          found.push([at, level])
        }
        latest.current = new Map(found)
        setLevels(latest.current)
        return
      }
      // A single folder around everything says little, so the levels below it open too.
      const first = [ROOT]
      let level = await load(ROOT)
      while (level.nodes.length === 1 && level.nodes[0].children && first.length < 20) {
        first.push(level.nodes[0].id)
        level = await load(level.nodes[0].id)
      }
      if (now === turn.current) setOpen((open) => new Set([...open, ...first]))
    })
  }, [source, planned])

  // Show where the selected symbol is.
  useEffect(() => {
    if (!id) return
    let left = false
    void attempt(async () => {
      const chain: string[] = []
      for (let after = ''; ;) {
        const page = await source({ op: 'parents', id, planned, after })
        chain.unshift(...page.nodes.map((node) => node.id).reverse())
        after = page.more
        if (!after) break
      }
      for (const [i, at] of [ROOT, ...chain.slice(0, -1)].entries()) {
        let level = await load(at)
        while (level.more && !level.nodes.some((node) => node.id === chain[i])) {
          level = await read(at, level)
          store([[at, level]])
        }
      }
      if (!left) setOpen((open) => new Set([...open, ROOT, ...chain.slice(0, -1)]))
    })
    return () => {
      left = true
    }
  }, [id, source, planned])

  const toggle = (at: string) =>
    void attempt(async () => {
      if (!open.has(at)) await load(at)
      setOpen((open) => {
        const next = new Set(open)
        if (!next.delete(at)) next.add(at)
        return next
      })
    })
  const more = (at: string) => void attempt(async () => store([[at, await read(at, latest.current.get(at))]]))
  // Every folder in view opens once. Files stay closed, because their symbols would hide the structure.
  const deeper = () =>
    void attempt(async () => {
      const closed: string[] = []
      const look = (at: string) => {
        const level = latest.current.get(at)
        for (const { id } of level?.nodes ?? []) {
          const [folders, files] = level?.inside[id] ?? [0, 0]
          if (open.has(id)) look(id)
          else if (folders + files) closed.push(id)
        }
      }
      look(ROOT)
      await Promise.all(closed.slice(0, TOGETHER).map(load))
      setOpen(new Set([...open, ...closed.slice(0, TOGETHER)]))
    })
  const fold = () => setOpen(new Set([ROOT]))
  return { levels, open, error, toggle, more, deeper, fold }
}
export type Branches = ReturnType<typeof useBranches>
