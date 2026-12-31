import type { CSSProperties } from 'react'
import type { NodeProps } from '@xyflow/react'
import { ChevronDown } from 'lucide-react'
import { titleOf, type Area } from '../../../domain/groups'
import type { Tint } from '../../../domain/routes'
import { Kind } from '../../panels/Tree'
import { titleHeight } from '../routing/regions'

export function AreaBox({ data, width }: NodeProps) {
  const area = data.area as Area
  const toggle = data.toggle as (id: string) => void
  const title = titleOf(area.names)
  const tint = data.tint as Tint | undefined
  // Backgrounds stack, so inner levels add less and titles stay readable at any depth.
  const depth = data.depth as number
  const strength = depth > 8 ? 0 : 13 / (1 + 0.6 * (depth - 1))
  return (
    <div
      className="area"
      role="group"
      aria-label={title}
      data-kind={area.type}
      data-level={area.id}
      data-tone={tint?.tone ?? 'slate'}
      style={{ '--shift': tint?.shift ?? 0, '--strength': strength + '%' } as CSSProperties}
    >
      <button
        aria-expanded="true"
        aria-label={'Fold ' + title}
        title={title}
        data-key={String(data.key)}
        tabIndex={data.stop ? 0 : -1}
        style={{ height: titleHeight, maxWidth: Math.min(width ?? 258, 258) }}
        onClick={() => toggle(area.id)}
      >
        <ChevronDown />
        <Kind node={{ id: area.id, label: title, type: area.type }} expanded />
        <strong>{titleOf(area.names, 3)}</strong>
        <small>{area.total}</small>
      </button>
    </div>
  )
}
