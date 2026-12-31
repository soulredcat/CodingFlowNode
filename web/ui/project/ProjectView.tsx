import { LayoutDashboard, PanelLeft, PanelRight, Plug, Search } from 'lucide-react'
import { useEffect, useState } from 'react'
import { sections } from '../../../desktop/bridge/project/schema.mjs'
import type { MapState } from '../../domain/useMap'
import { useNow, type Page, type Project, type Section } from '../../domain/work'
import { icons, titles } from './bits'
import { Details } from './Details'
import { Overview } from './Overview'
import { Part } from './Pages'
import { PartSelect, Trouble, useScope, Welcome } from './scope'
import { Setup } from './Setup'

const groups: [string, Section[]][] = [
  ['Plan', ['goals', 'limits', 'requests', 'roadmap', 'tasks', 'issues']],
  ['Quality', ['gates', 'evidence', 'rules', 'architecture', 'proposals']],
  ['Knowledge', ['info', 'nodes', 'decisions', 'discussions', 'notes', 'memory']],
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
  const { project } = m.work
  const page = m.view.page as Exclude<Page, '' | 'structure' | 'todo'>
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
  const { scoped } = useScope(m)
  const words = filter.trim().toLowerCase()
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
          <PartSelect m={m} />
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
          <Trouble m={m} />
          {setup && <Setup m={m} open={open} fail={fail} />}
          {!project || !scoped ? (
            <Welcome m={m} open={open} fail={fail} />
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
                words={words}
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
