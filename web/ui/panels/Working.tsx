import { nameOf } from '../../../desktop/bridge/project/schema.mjs'
import { covers } from '../../../desktop/bridge/project/rules.mjs'
import type { MapState } from '../../domain/useMap'
import { parts, useNow, type Entry, type Section } from '../../domain/work'
import { EntryLink } from '../project/bits'

// What the project file says about a symbol: its responsibility, the work on it and everything that names it.
export function Working({ m, id }: { m: MapState; id: string }) {
  const { project, symbols } = m.work
  const now = useNow()
  if (!project) return null
  const around = symbols.get(id)?.around ?? m.graph.areas.map((area) => area.id)
  const node = project.get('nodes', id)
  const found: { section: Section; entry: Entry }[] = parts.flatMap((section) =>
    project
      .list(section)
      .filter((entry) =>
        section === 'architecture'
          ? [entry.from, entry.to].includes(id)
          : entry.nodes?.some(
              // Rules for a folder hold for everything in it.
              (part) => part === id || (section === 'rules' && (around.includes(part) || covers(part, id)))
            )
      )
      .map((entry) => ({ section, entry }))
  )
  if (!node && !found.length) return null
  return (
    <section className="related">
      <div className="row">
        <h3>In the project</h3>
        <small>{found.length || ''}</small>
      </div>
      {node && (
        <button className="responsibility" onClick={() => m.openEntry('nodes', id)}>
          <span>
            {nameOf(node)}
            {node.title && node.text && <small>{node.text}</small>}
          </span>
        </button>
      )}
      {found.map(({ section, entry }) => (
        <EntryLink key={section + entry.id} m={m} section={section} entry={entry} now={now} leave />
      ))}
    </section>
  )
}
