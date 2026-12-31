import {
  Bug,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ListTree,
  ListChecks,
  Minus,
  PanelRight,
  Plus,
} from 'lucide-react'
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { plural, type SymbolNode } from '../../domain/model'
import type { MapState } from '../../domain/useMap'
import { nameOf } from '../project/bits'
import { Inspector } from '../panels/Inspector'
import { Kind } from '../panels/Tree'
import { ROOT, useBranches, type Branches, type Inside } from './branches'

const tones = ['blue', 'mint', 'violet', 'amber', 'cyan', 'orange', 'lime', 'pink', 'rose']
const zooms = [0.4, 0.5, 0.65, 0.8, 1, 1.25]

const words = ([folders, files, others]: Inside) =>
  [folders && plural(folders, 'folder'), files && plural(files, 'file'), others && plural(others, 'symbol')]
    .filter(Boolean)
    .join(' · ')

// The folders and files of the project as a map that grows to the right.
export function Structure({ m }: { m: MapState }) {
  const tree = useBranches(m)
  const [zoom, setZoom] = useState(4)
  const field = useRef<HTMLDivElement>(null)
  const { id } = m.view
  // Go to the selected part once, as soon as the folders around it are open.
  const shown = useRef('')
  useEffect(() => {
    const plate = id && shown.current !== id && field.current?.querySelector(`[data-id="${CSS.escape(id)}"]`)
    if (!plate) return
    shown.current = id
    plate.scrollIntoView({ block: 'center', inline: 'nearest' })
  }, [id, tree.open, tree.levels])
  const choose = (id: string) => {
    shown.current = id
    m.update({ id, mode: 'focus', target: '', inspect: '', depth: 1, direction: 'both' }, id === m.view.id)
  }
  return (
    <main className="workspace">
      <section className="center">
        <div className="toolbar">
          <h1>Structure</h1>
          <button className="bordered" title="Unfold every folder in view" onClick={tree.deeper}>
            <ListTree />
            Next level
          </button>
          <button title="Fold everything" onClick={tree.fold}>
            <ChevronsDownUp />
          </button>
          <div className="spacer" />
          <div className="zoom" role="group" aria-label="Size">
            <button title="Smaller" disabled={!zoom} onClick={() => setZoom(zoom - 1)}>
              <Minus />
            </button>
            <button title="Normal size" onClick={() => setZoom(4)}>
              {Math.round(zooms[zoom] * 100)}%
            </button>
            <button title="Larger" disabled={zoom === zooms.length - 1} onClick={() => setZoom(zoom + 1)}>
              <Plus />
            </button>
          </div>
          <button title="Toggle details" aria-pressed={m.inspector} onClick={() => m.showInspector(!m.inspector)}>
            <PanelRight />
          </button>
        </div>
        {tree.error && (
          <p className="notice" role="alert">
            {tree.error}
          </p>
        )}
        <div className="structure" ref={field} onPointerDown={drag} onKeyDown={walk}>
          <div className="levels" style={{ zoom: zooms[zoom] }} role="tree" aria-label="Folders and files">
            <Twigs m={m} tree={tree} at={ROOT} level={1} choose={choose} />
          </div>
        </div>
      </section>
      {m.inspector && <Inspector m={m} />}
    </main>
  )
}

type TwigsProps = { m: MapState; tree: Branches; at: string; level: number; choose: (id: string) => void }
function Twigs({ m, tree, at, level, choose }: TwigsProps) {
  const { nodes = [], inside = {}, more } = tree.levels.get(at) ?? {}
  // The first level with several parts gives each of them a color.
  const colored = nodes.length > 1 && isFirstSplit(tree, at)
  return (
    <div className="twigs" role={level > 1 ? 'group' : undefined}>
      {nodes.map((node, place) => {
        const open = !!node.children && tree.open.has(node.id)
        return (
          <div key={node.id} className="limb" data-tone={colored ? tones[place % tones.length] : undefined}>
            <Box {...{ m, tree, node, level, open, choose }} inside={inside[node.id]} />
            {open && <Twigs m={m} tree={tree} at={node.id} level={level + 1} choose={choose} />}
          </div>
        )
      })}
      {more && (
        <div className="limb">
          <button className="more" onClick={() => tree.more(at)}>
            Show more
          </button>
        </div>
      )}
    </div>
  )
}

function isFirstSplit({ levels }: Branches, at: string) {
  let level = ROOT
  for (let deep = 0; deep < 20; deep++) {
    const nodes = levels.get(level)?.nodes ?? []
    if (level === at) return true
    if (nodes.length !== 1) return false
    level = nodes[0].id
  }
  return false
}

type BoxProps = Omit<TwigsProps, 'at'> & { node: SymbolNode; inside?: Inside; open: boolean }
function Box({ m, tree, node, level, open, inside, choose }: BoxProps) {
  const { id, label, type } = node
  const chosen = m.view.id === id
  const mark = m.work.marks.get(id)
  const duty = m.work.project?.get('nodes', id)
  return (
    <div
      className="plate"
      data-type={type}
      role="treeitem"
      aria-level={level}
      aria-expanded={node.children ? open : undefined}
      aria-selected={chosen}
    >
      <button
        className="part-name"
        data-id={id}
        title={duty ? id + '\n' + nameOf(duty) : id}
        // The first click opens a part and shows its details, and another one closes it.
        onClick={() => {
          if (node.children && (!open || chosen)) tree.toggle(id)
          choose(id)
        }}
      >
        <Kind node={node} expanded={open} />
        <span>
          <b>{label}</b>
          <small>{inside ? words(inside) : type}</small>
        </span>
        {!!mark?.tasks.length && (
          <small className="mark" data-tone="blue" title={mark.tasks.map(nameOf).join('\n')}>
            <ListChecks />
            {mark.tasks.length}
          </small>
        )}
        {!!mark?.issues.length && (
          <small className="mark" data-tone="rose" title={mark.issues.map(nameOf).join('\n')}>
            <Bug />
            {mark.issues.length}
          </small>
        )}
      </button>
      {node.children && (
        <button
          className="fold"
          title={(open ? 'Fold ' : 'Unfold ') + label}
          tabIndex={-1}
          onClick={() => tree.toggle(id)}
        >
          {open ? <ChevronDown /> : <ChevronRight />}
        </button>
      )}
    </div>
  )
}

// Drag the empty space to move around.
function drag(event: PointerEvent<HTMLDivElement>) {
  const field = event.currentTarget
  if (event.button || (event.target as Element).closest('button')) return
  // The scroll bars keep working.
  const { left, top } = field.getBoundingClientRect()
  if (event.clientX - left > field.clientWidth || event.clientY - top > field.clientHeight) return
  const start = { x: event.clientX + field.scrollLeft, y: event.clientY + field.scrollTop }
  field.setPointerCapture(event.pointerId)
  const move = (e: globalThis.PointerEvent) => field.scrollTo(start.x - e.clientX, start.y - e.clientY)
  field.addEventListener('pointermove', move)
  field.addEventListener('lostpointercapture', () => field.removeEventListener('pointermove', move), {
    once: true,
  })
}

// Up and down go from part to part. Right opens one, and left closes it or goes to what holds it.
function walk(event: KeyboardEvent<HTMLDivElement>) {
  const from = (event.target as Element).closest<HTMLElement>('.part-name')
  if (!from || !event.key.startsWith('Arrow') || event.altKey) return
  event.preventDefault()
  const all = [...event.currentTarget.querySelectorAll<HTMLElement>('.part-name')]
  const open = from.parentElement!.getAttribute('aria-expanded')
  const step = { ArrowDown: 1, ArrowUp: -1 }[event.key]
  if (step) all[all.indexOf(from) + step]?.focus()
  else if (open === String(event.key === 'ArrowLeft'))
    from.parentElement!.querySelector<HTMLElement>('.fold')?.click()
  else if (event.key === 'ArrowRight') open && all[all.indexOf(from) + 1]?.focus()
  else from.closest('.twigs')?.parentElement?.querySelector<HTMLElement>('.part-name')?.focus()
}
