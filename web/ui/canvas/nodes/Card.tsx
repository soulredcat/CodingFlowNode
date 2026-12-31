import type { CSSProperties } from 'react'
import { Handle, Position, type NodeProps } from '@xyflow/react'
import { ChevronsUpDown, CircleDot } from 'lucide-react'
import { locationOf, type SymbolNode } from '../../../domain/model'
import { titleOf, type Folded } from '../../../domain/groups'
import type { Route, Tint } from '../../../domain/routes'
import { Kind } from '../../panels/Tree'

const classes = (...names: unknown[]) => names.filter(Boolean).join(' ')

export function Card({ data }: NodeProps) {
  const symbol = data.symbol as SymbolNode
  const route = data.route as Route
  const place = locationOf(symbol).split(/[\\/]/).at(-1)
  return (
    <div
      className={classes('card', data.active && 'active', data.compact && 'compact', symbol.planned && 'planned')}
      data-tone={route.tone}
      data-role={route.role}
      title={symbol.label + ' · ' + locationOf(symbol) + ' · ' + route.role}
    >
      <Handle type="target" position={Position.Left} />
      <div className="route-role">
        {data.step ? String(data.step) + ' · ' : ''}
        {route.role}
        {!!data.active && <CircleDot aria-label="Selected" />}
      </div>
      <div>
        <Kind node={symbol} />
        <strong>{symbol.label}</strong>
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
  return (
    <div
      className="tinted"
      data-tone={tint?.tone ?? 'slate'}
      style={{ '--shift': tint?.shift ?? 0 } as CSSProperties}
    >
      <div
        className={classes('card folded', data.active && 'active', data.compact && 'compact')}
        data-level={folded.id}
        title={title + '\n' + folded.symbols.map((n) => n.label).join('\n')}
      >
        <Handle type="target" position={Position.Left} />
        <div className="route-role">
          {count} symbol{count === 1 ? '' : 's'}
          <button
            aria-expanded="false"
            aria-label={'Open ' + title}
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
          <strong>{titleOf(folded.names, 3)}</strong>
        </div>
        <span>{folded.symbols.map((n) => n.label).join(', ')}</span>
        <Handle type="source" position={Position.Right} />
      </div>
    </div>
  )
}
