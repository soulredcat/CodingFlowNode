import {
  ChevronDown,
  ChevronRight,
  Folder,
  FolderOpen,
  FileCode2,
  Braces,
  Box,
  Boxes,
  Pin,
  Flag,
  PanelLeftClose,
  FileText,
  Globe,
  FunctionSquare,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { Answer, SymbolNode } from '../../domain/model'
import type { MapState } from '../../domain/useMap'

// Height of one row in the tree, matching .branch.
const line = 28

export function Kind({ node, expanded = false }: { node: SymbolNode; expanded?: boolean }) {
  const Icon =
    node.type === 'function'
      ? FunctionSquare
      : node.type === 'class'
        ? Braces
        : node.type === 'folder'
          ? expanded
            ? FolderOpen
            : Folder
          : node.type === 'file'
            ? FileCode2
            : node.type === 'doc'
              ? FileText
              : node.type === 'external'
                ? Globe
                : node.type === 'group'
                  ? Boxes
                  : Box
  return <Icon className={node.type === 'function' ? 'mint' : ''} />
}
export function Tree({ m }: { m: MapState }) {
  const {
    source,
    view: { planned },
    roots,
    entries,
  } = m
  const id = m.view.mode === 'impact' ? m.view.id : m.view.inspect || m.view.id
  const [folders, setFolders] = useState(new Map<string, Answer>())
  const [busy, setBusy] = useState(new Set<string>())
  const [error, setError] = useState('')
  const list = useRef<HTMLDivElement>(null)
  const [scroll, setScroll] = useState(0)
  const [height, setHeight] = useState(800)
  const [cursor, setCursor] = useState(0)
  const [showEntry, setEntry] = useState(false)
  const generation = useRef(0)
  const latest = useRef(folders)
  latest.current = folders
  useEffect(() => {
    const box = list.current!
    const observer = new ResizeObserver(() => setHeight(box.clientHeight))
    observer.observe(box)
    return () => observer.disconnect()
  }, [])
  async function expand(item: string, more = false) {
    const old = latest.current.get(item)
    if (!more && old) {
      setFolders((data) => {
        const next = new Map(data)
        next.delete(item)
        return next
      })
      return
    }
    setBusy((s) => new Set(s).add(item))
    try {
      const data = await source({ op: 'children', id: item, planned, after: old?.more })
      if (old) data.nodes = old.nodes.concat(data.nodes)
      setFolders((s) => new Map(s).set(item, data))
      setError('')
    } catch {
      setError('Could not load this branch.')
    } finally {
      setBusy((s) => {
        const n = new Set(s)
        n.delete(item)
        return n
      })
    }
  }
  // Load the open folders again when the file has a new version. They stay in view until all are ready.
  const loaded = useRef(source)
  useEffect(() => {
    if (loaded.current === source) return
    loaded.current = source
    let left = false
    async function renew() {
      const next = new Map<string, Answer | undefined>()
      for (const [item, old] of latest.current) {
        const ask = (after?: string) => source({ op: 'children', id: item, planned, after })
        let data = await ask().catch(() => undefined)
        while (data?.more && data.nodes.length < old.nodes.length) {
          const page = await ask(data.more)
          data = { ...page, nodes: data.nodes.concat(page.nodes) }
        }
        if (left) return
        next.set(item, data?.nodes.length ? data : undefined)
      }
      setFolders((now) => {
        const rows = [...now].map(([item, old]) => [item, next.has(item) ? next.get(item) : old] as const)
        return new Map(rows.filter((row): row is [string, Answer] => !!row[1]))
      })
    }
    void renew().catch(() => setError('Could not load every branch again.'))
    return () => {
      left = true
    }
  }, [source])
  // A symbol that a new version of the file removed is replaced first.
  const replaced = !!m.lost?.busy
  useEffect(() => {
    if (!id || replaced) return
    const token = ++generation.current
    setError('')
    async function reveal() {
      const path = new Set<string>()
      let after = ''
      do {
        const page = await source({ op: 'parents', id, planned, after })
        if (token !== generation.current) return
        for (const n of page.nodes) {
          if (path.has(n.id)) throw Error('Repeated folder')
          path.add(n.id)
        }
        after = page.more
      } while (after)
      path.delete(id)
      for (const p of Array.from(path).reverse()) {
        if (token !== generation.current) return
        if (!latest.current.has(p)) await expand(p)
      }
    }
    void reveal().catch(() => setError('Could not reveal the selected symbol.'))
    return () => {
      generation.current++
    }
  }, [id, planned, source, replaced])
  type Row = { node?: SymbolNode; level: number; parent: string }
  const rows: Row[] = []
  const stack: Row[] = []
  function push(data: Answer, level: number, parent: string) {
    if (data.more) stack.push({ level, parent })
    for (let i = data.nodes.length - 1; i >= 0; i--) stack.push({ node: data.nodes[i], level, parent })
  }
  push(roots.data, 1, '')
  const visited = new Set<string>()
  while (stack.length) {
    const row = stack.pop()!
    const key = row.node?.id
    if (key && visited.has(key)) continue
    rows.push(row)
    if (key) {
      visited.add(key)
      const data = folders.get(key)
      if (data) push(data, row.level + 1, key)
    }
  }
  const index = rows.findIndex((r) => r.node?.id === id)
  useEffect(() => {
    if (index < 0 || !list.current) return
    setCursor(index)
    const y = index * line
    if (y < list.current.scrollTop || y + line > list.current.scrollTop + height)
      list.current.scrollTop = Math.max(0, y - height / 2)
  }, [index, id, height])
  const start = Math.max(0, Math.floor(scroll / line) - 5)
  const act = (r: Row) => (r.node ? m.open(r.node.id) : r.parent ? void expand(r.parent, true) : void roots.more())
  function keys(e: React.KeyboardEvent) {
    const row = rows[cursor]
    if (!row) return
    let pos = cursor
    if (e.key === 'ArrowDown') pos++
    else if (e.key === 'ArrowUp') pos--
    else if (e.key === 'Home') pos = 0
    else if (e.key === 'End') pos = rows.length - 1
    else if (e.key === 'Enter') act(row)
    else if (e.key === 'ArrowRight' && row.node?.children) {
      if (!folders.has(row.node.id)) void expand(row.node.id)
      else pos++
    } else if (e.key === 'ArrowLeft') {
      if (row.node && folders.has(row.node.id)) void expand(row.node.id)
      else pos = rows.findIndex((r) => r.node?.id === row.parent)
    } else return
    e.preventDefault()
    pos = Math.min(rows.length - 1, Math.max(0, pos))
    setCursor(pos)
    if (pos * line < scroll || (pos + 1) * line > scroll + height) list.current!.scrollTop = pos * line
  }
  return (
    <aside className="tree">
      <div className="row">
        <h2>Structure</h2>
        <div className="spacer" />
        <button title="Project overview" aria-pressed={m.view.mode === 'project'} onClick={() => m.showProject()}>
          <Boxes />
        </button>
        <button title="Hide structure" onClick={() => m.showTree(false)}>
          <PanelLeftClose />
        </button>
      </div>
      {entries.data.nodes.length > 0 && (
        <button
          className="entry"
          onClick={() =>
            entries.data.nodes.length === 1 ? m.open(entries.data.nodes[0].id) : setEntry(!showEntry)
          }
        >
          <Flag />
          Start here
          <ChevronDown />
        </button>
      )}
      {showEntry && (
        <div className="entries">
          {entries.data.nodes.map((n) => (
            <button key={n.id} title={n.file} onClick={() => m.open(n.id)}>
              <div>
                {n.label}
                <small>{n.file}</small>
              </div>
            </button>
          ))}
          {entries.data.more && <button onClick={entries.more}>More entries</button>}
        </div>
      )}
      {m.pinned
        .filter((n) => planned || !n.planned)
        .map((n) => (
          <button key={n.id} className="entry" onClick={() => m.open(n.id)}>
            <Pin />
            {n.label}
          </button>
        ))}
      {error && <small>{error}</small>}
      <div
        className="branches"
        ref={list}
        tabIndex={0}
        role="tree"
        aria-label="Symbols"
        aria-activedescendant={'tree-' + cursor}
        onKeyDown={keys}
        onScroll={(e) => setScroll(e.currentTarget.scrollTop)}
      >
        <div style={{ height: rows.length * line, position: 'relative' }}>
          {rows.slice(start, start + Math.ceil(height / line) + 10).map(({ node: n, level, parent }, offset) => {
            const i = start + offset,
              expanded = n && folders.has(n.id)
            return (
              <div
                key={n?.id ?? 'next:' + parent}
                id={'tree-' + i}
                role="treeitem"
                aria-expanded={n?.children ? expanded : undefined}
                aria-level={level}
                aria-selected={n?.id === id}
                className={'branch ' + (cursor === i ? 'cursor' : '')}
                style={{ top: i * line, paddingLeft: Math.min(level - 1, 7) * 11 + 2 }}
              >
                {n?.children ? (
                  <button
                    tabIndex={-1}
                    disabled={busy.has(n.id)}
                    title={expanded ? 'Collapse' : 'Expand'}
                    onClick={() => expand(n.id)}
                  >
                    {expanded ? <ChevronDown /> : <ChevronRight />}
                  </button>
                ) : (
                  <i />
                )}
                <button
                  tabIndex={-1}
                  className="name"
                  title={n ? n.label + (n.file ? '\n' + n.file : '') : undefined}
                  aria-label={n?.label || 'Show more'}
                  onClick={() => {
                    setCursor(i)
                    act(rows[i])
                  }}
                >
                  {n && <Kind node={n} expanded={expanded} />}
                  <span>{n?.label ?? 'Show more'}</span>
                  {n?.planned && <small>Plan</small>}
                </button>
              </div>
            )
          })}
        </div>
      </div>
    </aside>
  )
}
