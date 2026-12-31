import { AlertCircle, LayoutDashboard, PanelLeft, PanelRight, Plug, Search } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { sections } from '../../../desktop/bridge/project/schema.mjs'
import type { MapState } from '../../domain/useMap'
import { useNow, type Entry, type Page, type Project, type Section } from '../../domain/work'
import { icons, titles } from './bits'
import { Details } from './Details'
import { Overview } from './Overview'
import { Part } from './Pages'
import { Setup } from './Setup'

const groups: [string, Section[]][] = [
  ['Plan', ['goals', 'roadmap', 'tasks', 'issues']],
  ['Quality', ['gates', 'evidence', 'rules', 'architecture']],
  ['Knowledge', ['info', 'nodes', 'decisions', 'memory']],
  ['Team', ['agents', 'sessions']],
]

type Props = { m: MapState; open: () => void; fail: (e: unknown) => void }

function Menu({ m, project, close }: { m: MapState; project?: Project; close: () => void }) {
  const item = (page: Page, title: string, Icon = LayoutDashboard, count = 0) => (
    <button
      key={page}
      aria-current={m.view.page === page ? 'page' : undefined}
      onClick={() => {
        m.update({ page, entry: '' })
        if (window.innerWidth < 880) close()
      }}
    >
      <Icon />
      {title}
      {count > 0 && <small>{count}</small>}
    </button>
  )
  return (
    <nav className="tree menu" aria-label="Project">
      {item('overview', 'Overview')}
      {groups.map(([name, list]) => (
        <section key={name} aria-label={name}>
          <h3>{name}</h3>
          {list.map((section) => item(section, titles[section], icons[section], project?.list(section).length))}
        </section>
      ))}
    </nav>
  )
}

export function ProjectView({ m, open, fail }: Props) {
  const { project, error, file } = m.work
  const page = m.view.page as Exclude<Page, ''>
  const now = useNow()
  const [filter, setFilter] = useState('')
  const [listed, setListed] = useState(false)
  const [setup, setSetup] = useState(false)
  // The pages leave room for the menu in windows where the map needs all of it.
  const [menu, showMenu] = useState(window.innerWidth >= 880)
  useEffect(() => {
    setFilter('')
    setSetup(false)
  }, [page])
  const { parts, within } = m.work
  const part = parts.some(({ id }) => id === m.view.part) ? m.view.part : ''
  // The same project with the entries of one part only.
  const scoped = useMemo(
    (): Project | undefined =>
      project && part
        ? { ...project, list: (section) => project.list(section).filter((entry) => within(part, section, entry)) }
        : project,
    [project, part, within]
  )
  const words = filter.trim().toLowerCase()
  const matches = (entry: Entry) => !words || JSON.stringify(entry).toLowerCase().includes(words)
  return (
    <main className="workspace">
      {menu && <Menu m={m} project={scoped} close={() => showMenu(false)} />}
      <section className="center">
        <div className="toolbar">
          <button title="Toggle menu" aria-pressed={menu} onClick={() => showMenu(!menu)}>
            <PanelLeft />
          </button>
          <h1>{page === 'overview' ? (project?.name ?? 'Project') : titles[page]}</h1>
          {page === 'tasks' && (
            <div className="toggle">
              <button aria-pressed={!listed} onClick={() => setListed(false)}>
                Board
              </button>
              <button aria-pressed={listed} onClick={() => setListed(true)}>
                List
              </button>
            </div>
          )}
          {parts.length > 1 && (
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
          )}
          <div className="spacer" />
          {project && page !== 'overview' && (
            <label className="filter">
              <Search />
              <input
                aria-label="Filter this page"
                placeholder="Filter"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
              />
            </label>
          )}
          {project && (
            <button className="bordered" aria-pressed={setup} onClick={() => setSetup(!setup)}>
              <Plug />
              Connect agents
            </button>
          )}
          <button title="Toggle details" aria-pressed={m.inspector} onClick={() => m.showInspector(!m.inspector)}>
            <PanelRight />
          </button>
        </div>
        <div className="page">
          {error && (
            <div className="notice" role="alert">
              <AlertCircle />
              {file?.name}: {error}
              {project && ' The last good version is shown.'}
            </div>
          )}
          {setup && <Setup m={m} open={open} fail={fail} />}
          {!project || !scoped ? (
            <div className="welcome">
              <h2>Plan this project with your coding agents</h2>
              <p>
                Goals, roadmap, tasks, gates, decisions and memory in one file that every agent shares. Agents take
                tasks without getting in each other's way, and you see here who does what.
              </p>
              <Setup m={m} open={open} fail={fail} />
            </div>
          ) : page === 'overview' ? (
            <Overview m={m} project={project} scoped={scoped} now={now} />
          ) : (
            <>
              <p className="about">{sections[page].about}</p>
              <Part
                m={m}
                project={project}
                scoped={scoped}
                section={page}
                now={now}
                matches={matches}
                listed={listed}
              />
            </>
          )}
        </div>
      </section>
      {m.inspector && project && scoped && <Details m={m} project={project} scoped={scoped} now={now} />}
    </main>
  )
}
