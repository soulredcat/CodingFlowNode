import { ChevronsDownUp, ChevronsUpDown, Group, Palette } from 'lucide-react'
import type { MapState } from '../../domain/useMap'
import { areaIds, type Grouping } from '../../domain/groups'
import { legendEntries, type ColorMode } from '../../domain/routes'
import type { Scene } from './layout'

type Props = { m: MapState; scene: Scene; highlight: string; select: (key: string) => void }

export function Legend({ m, scene, highlight, select }: Props) {
  const entries = legendEntries(scene.cards.flatMap(({ symbols }) => symbols.map((n) => m.routes.get(n.id)!)))
  const open = areaIds(scene.root)
  return (
    <div className="route-legend" role="group" aria-label="Map colors and groups">
      <label>
        <Group />
        <select
          aria-label="Group by"
          value={m.grouping}
          onChange={(e) => m.setGrouping(e.target.value as Grouping)}
        >
          {m.named && <option value="named">Groups</option>}
          <option value="folder">Folders</option>
          <option value="off">No groups</option>
        </select>
      </label>
      {m.grouping !== 'off' && (
        <div className="fold-all">
          <button
            title="Fold all groups"
            disabled={!open.length}
            onClick={() => m.setClosed(new Set([...m.closed, ...open]))}
          >
            <ChevronsDownUp />
          </button>
          <button title="Open all groups" disabled={!m.closed.size} onClick={() => m.setClosed(new Set())}>
            <ChevronsUpDown />
          </button>
        </div>
      )}
      <label>
        <Palette />
        <select
          aria-label="Color by"
          value={m.colorBy}
          onChange={(e) => {
            select('')
            m.setColorBy(e.target.value as ColorMode)
          }}
        >
          <option value="role">Role</option>
          <option value="file">File</option>
          {m.grouping !== 'off' && <option value="group">Group</option>}
        </select>
      </label>
      <div className="route-keys">
        {entries.map(({ key, label, tone }) => (
          <button
            key={key}
            aria-pressed={highlight === key}
            title={'Highlight ' + (key.startsWith('file:') ? key.slice(5) : label)}
            data-tone={tone}
            onClick={() => select(highlight === key ? '' : key)}
          >
            <span>{label}</span>
          </button>
        ))}
      </div>
    </div>
  )
}
