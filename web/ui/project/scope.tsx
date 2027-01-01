import { AlertCircle } from 'lucide-react'
import { useMemo } from 'react'
import type { MapState } from '../../domain/useMap'
import type { Project } from '../../domain/work'
import { Setup } from './Setup'

// The same project with the entries of one part of the map only.
export function useScope(m: MapState) {
  const { project, parts, within } = m.work
  const part = parts.some(({ id }) => id === m.view.part) ? m.view.part : ''
  const scoped = useMemo(
    (): Project | undefined =>
      project && part
        ? { ...project, list: (section) => project.list(section).filter((entry) => within(part, section, entry)) }
        : project,
    [project, part, within]
  )
  return { part, scoped }
}

export function PartSelect({ m }: { m: MapState }) {
  const { part } = useScope(m)
  const { parts } = m.work
  if (parts.length < 2) return null
  return (
    <select
      aria-label="Part of the map"
      value={part}
      onChange={(e) => m.update({ part: e.target.value, entry: '' })}
    >
      <option value="">All parts</option>
      {parts.map(({ id, label }) => (
        <option key={id} value={id}>
          {label}
        </option>
      ))}
    </select>
  )
}

export function Trouble({ m }: { m: MapState }) {
  const { error, file, project } = m.work
  const changed = file?.engine?.changed
  return (
    <>
      {changed && (
        <div className="notice" role="alert">
          <AlertCircle />
          CodingFlowNode itself was changed: {changed.slice(0, 3).join(', ')}
          {changed.length > 3 && ` and ${changed.length - 3} more`}. Agents get no answers until you install it
          again.
        </div>
      )}
      {error && (
        <div className="notice" role="alert">
          <AlertCircle />
          {file?.name}: {error}
          {project && ' The last good version is shown.'}
        </div>
      )}
    </>
  )
}

export function Welcome({ m, open, fail }: { m: MapState; open: () => void; fail: (e: unknown) => void }) {
  return (
    <div className="welcome">
      <h2>Plan this project with your coding agents</h2>
      <p>
        Goals, phases, tasks, gates, discussions and memory in one file that every agent shares. Agents take tasks
        without getting in each other's way, and you see here who does what and why something is still open.
      </p>
      <Setup m={m} open={open} fail={fail} />
    </div>
  )
}
