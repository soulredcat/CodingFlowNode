import { FolderTree, Gauge, ListChecks, Star, Workflow, type LucideIcon } from 'lucide-react'
import { kept } from '../../../desktop/bridge/ratings/format.mjs'
import type { MapState } from '../../domain/useMap'
import { isApart, type Page } from '../../domain/work'

// The tabs of the app. Each one keeps its place while another one is open.
export function Modes({ m }: { m: MapState }) {
  const { page } = m.view
  const { active } = m.work
  const tab = (name: string, title: string, Icon: LucideIcon, to: Page, pressed: boolean, count = 0) => (
    <button
      aria-pressed={pressed}
      title={title}
      aria-label={count ? `${name}, ${count} in progress` : name}
      onClick={() => m.update({ page: to })}
    >
      <Icon />
      <span>{name}</span>
      {count > 0 && <b>{count}</b>}
    </button>
  )
  const inProject = !!page && !isApart(page)
  const isRating = kept.includes(page)
  return (
    <div className="toggle modes" role="group" aria-label="Mode">
      {tab('Nodes', 'Explore the code map', Workflow, '', !page)}
      {tab('Structure', 'Folders and files, and what is inside', FolderTree, 'structure', page === 'structure')}
      {tab('Todo', 'Phases, tasks and why they are open', ListChecks, 'todo', page === 'todo', active)}
      {tab('Ratings', 'Each part next to the three best similar repositories', Star, 'ratings', isRating)}
      {tab('Project', 'Goals, rules, decisions and agents', Gauge, m.lastPage, inProject)}
    </div>
  )
}
