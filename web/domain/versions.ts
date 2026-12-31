import { useEffect, useRef, useState } from 'react'
import { unavailable, type Answer, type Source, type SymbolNode } from './model'
import type { View } from './useMap'

const none: ReadonlySet<string> = new Set()

// The symbols that a new version of the file added to the same view. They stand out for a moment.
export function useFresh(source: Source, key: string | undefined, loaded: boolean, graph: Answer) {
  const [fresh, setFresh] = useState(none)
  const last = useRef<{ source?: Source; key?: string; graph: Answer }>({ graph })
  useEffect(() => {
    const before = last.current
    if (!loaded || (before.key === key && before.graph === graph)) return
    last.current = { source, key, graph }
    if (before.key !== key) return setFresh(none)
    // Another page of the same version is nothing new.
    if (before.source === source) return
    const known = new Set([...before.graph.nodes, ...before.graph.areas].map((n) => n.id))
    const added = [...graph.nodes, ...graph.areas].filter((n) => !known.has(n.id)).map((n) => n.id)
    setFresh(added.length ? new Set(added) : none)
  }, [source, key, loaded, graph])
  useEffect(() => {
    if (!fresh.size) return
    const timer = setTimeout(() => setFresh(none), 8000)
    return () => clearTimeout(timer)
  }, [fresh])
  return fresh
}

type Shown = {
  source: Source
  view: View
  graph: Answer
  symbol?: SymbolNode
  pinned: SymbolNode[]
  setPinned: (nodes: SymbolNode[]) => void
  update: (patch: Partial<View>, replace?: boolean) => void
  showProject: (replace?: boolean) => void
}

// A new version of the file may no longer contain what is shown. The closest part around it takes its place.
// Answers with the name of the missing symbol, and whether the check still runs.
export function useRepair(shown: Shown) {
  const { source, view } = shown
  const [state, set] = useState({ id: '', name: '', busy: false })
  const checked = useRef(source)
  useEffect(() => {
    if (checked.current === source) return
    checked.current = source
    let left = false
    const { planned } = view
    const find = async (id: string) => {
      try {
        return (await source({ op: 'detail', id, planned })).nodes[0]
      } catch (error) {
        // Other errors say nothing about the symbol.
        if (error instanceof Error && error.message.includes(unavailable)) return undefined
        throw error
      }
    }
    const focus = (id: string) =>
      shown.update({ id, mode: 'focus', target: '', inspect: '', depth: 1, direction: 'both' }, true)
    async function repair() {
      const { graph, symbol, pinned } = shown
      const pins = []
      for (const pin of pinned) pins.push(await find(pin.id))
      if (left) return
      if (pinned.length) shown.setPinned(pins.filter((pin) => !!pin))
      const [target, inspect] = [
        !view.target || !!(await find(view.target)),
        !view.inspect || !!(await find(view.inspect)),
      ]
      if (left) return
      const known = new Map([...graph.areas, ...graph.nodes].map((n) => [n.id, n]))
      if (view.id && !(await find(view.id))) {
        let around = (symbol ?? known.get(view.id))?.parent
        while (around && !(await find(around))) around = known.get(around)?.parent
        if (left) return
        if (view.mode === 'full') shown.update({ id: around ?? '', inspect: '' }, true)
        else if (around) focus(around)
        else shown.showProject(true)
        return set({ id: around ?? '', name: symbol?.label ?? known.get(view.id)?.label ?? view.id, busy: false })
      }
      if (left) return
      if (!target) {
        focus(view.id)
        return set({ id: view.id, name: known.get(view.target)?.label ?? view.target, busy: false })
      }
      if (!inspect) shown.update({ inspect: '' }, true)
      set({ id: '', name: '', busy: false })
    }
    set({ id: '', name: '', busy: true })
    void repair().catch(() => !left && set({ id: '', name: '', busy: false }))
    return () => {
      left = true
    }
  }, [source])
  // The note belongs to the view it led to.
  return state.busy || (state.name && state.id === view.id) ? state : undefined
}
