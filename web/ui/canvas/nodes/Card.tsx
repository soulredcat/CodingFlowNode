import type { CSSProperties } from 'react'
import { Handle, Position, type NodeProps } from '@xyflow/react'
import { ChevronsUpDown, CircleDot } from 'lucide-react'
import { locationOf, type SymbolNode } from '../../../domain/model'
import { titleOf, type Folded } from '../../../domain/groups'
import type { Route, Tint } from '../../../domain/routes'
import { Kind } from '../../panels/Tree'
import type { Mark, Project } from '../../../domain/work'
import { Name } from './Name'
import { describeMark, WorkMark } from './WorkMark'

const classes = (...names: unknown[]) => names.filter(Boolean).join(' ')

export function Card({ data }: NodeProps) {
  const mark = data.mark as Mark | undefined
  const project = data.project as Project
  const symbol = data.symbol as SymbolNode
  const route = data.route as Route
  const place = locationOf(symbol).split(/[\\/]/).at(-1)
  return (
    <div
      className={classes('card', data.active && 'active', data.compact && 'compact', symbol.planned && 'planned')}
      data-tone={route.tone}
      data-role={route.role}
      data-key={String(data.card)}
      data-fresh={data.added || undefined}
      role="button"
      tabIndex={data.stop ? 0 : -1}
      aria-current={data.active ? 'true' : undefined}
      aria-label={[
        symbol.label,
        data.added && 'New',
        route.role,
        locationOf(symbol),
        mark && describeMark(mark, project),
      ]
        .filter(Boolean)
        .join(' · ')}
      title={symbol.label + ' · ' + locationOf(symbol) + ' · ' + route.role}
    >
      {mark && <WorkMark mark={mark} project={project} />}
      <Handle type="target" position={Position.Left} />
      <div className="route-role">
        {data.step ? String(data.step) + ' · ' : ''}
        {route.role}
        {!!data.active && <CircleDot />}
      </div>
      <div>
        <Kind node={symbol} />
        <Name width={220} height={data.compact ? 58 : 92}>
          {symbol.label}
        </Name>
      </div>
      <span>
        {symbol.planned ? 'Planned · ' : ''}
        {place === symbol.label ? symbol.type : place}
      </span>
      <Handle type="source" position={Position.Right} />
    </div>
  )
}

export function FoldedCard({ data }: NodeProps) {
  const folded = data.folded as Folded
  const toggle = data.toggle as (id: string) => void
  const title = titleOf(folded.names)
  const tint = data.tint as Tint | undefined
  const count = folded.symbols.length
  const mark = data.mark as Mark | undefined
  return (
    <div
      className="tinted"
      data-tone={tint?.tone ?? 'slate'}
      style={{ '--shift': tint?.shift ?? 0 } as CSSProperties}
    >
      <div
        className={classes('card folded', data.active && 'active', data.compact && 'compact')}
        data-level={folded.id}
        data-fresh={data.added || undefined}
        title={title + '\n' + folded.symbols.map((n) => n.label).join('\n')}
      >
        {mark && <WorkMark mark={mark} project={data.project as Project} />}
        <Handle type="target" position={Position.Left} />
        <div className="route-role">
          {count} symbol{count === 1 ? '' : 's'}
          <button
            aria-expanded="false"
            aria-label={'Open ' + title}
            data-key={String(data.card)}
            tabIndex={data.stop ? 0 : -1}
            onClick={(event) => {
              event.stopPropagation()
              toggle(folded.id)
            }}
          >
            <ChevronsUpDown />
          </button>
        </div>
        <div>
          <Kind node={{ ...folded, label: title }} />
          <Name width={176} height={data.compact ? 58 : 92}>
            {titleOf(folded.names, 3)}
          </Name>
        </div>
        <span>{folded.symbols.map((n) => n.label).join(', ')}</span>
        <Handle type="source" position={Position.Right} />
      </div>
    </div>
  )
}
