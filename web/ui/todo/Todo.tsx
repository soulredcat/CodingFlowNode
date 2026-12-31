import { ChevronsDownUp, ChevronsUpDown, PanelRight, Search } from 'lucide-react'
import { useMemo, useState } from 'react'
import type { MapState } from '../../domain/useMap'
import { useNow } from '../../domain/work'
import { Details } from '../project/Details'
import { PartSelect, Trouble, useScope, Welcome } from '../project/scope'
import { Outline } from './Outline'
import { rowsOf, type Show } from './rows'

const shows: [Show, string][] = [
  ['all', 'All'],
  ['open', 'Open'],
  ['stuck', 'Blocked or waiting'],
]

// Everything there is to do, by phase and sub-phase, and what keeps it from being done.
export function Todo({ m, open, fail }: { m: MapState; open: () => void; fail: (e: unknown) => void }) {
  const { project } = m.work
  const { scoped } = useScope(m)
  const now = useNow()
  const [show, setShow] = useState<Show>('all')
  const [filter, setFilter] = useState('')
  // Counts up, so that the same button works again after some rows were opened by hand.
  const [all, setAll] = useState<{ open?: boolean; turn: number }>({ turn: 0 })
  const count = useMemo(() => {
    const tasks = scoped ? rowsOf(scoped).filter((row) => row.section === 'tasks' && !row.tasks) : []
    return {
      all: tasks.length,
      open: tasks.filter((row) => row.open).length,
      stuck: tasks.filter((row) => row.stuck).length,
    }
  }, [scoped])
  return (
    <main className="workspace">
      <section className="center">
        <div className="toolbar">
          <h1>Todo</h1>
          {project && (
            <>
              <div className="toggle" role="group" aria-label="Show">
                {shows.map(([key, title]) => (
                  <button key={key} aria-pressed={show === key} onClick={() => setShow(key)}>
                    {title}
                    <small>{count[key]}</small>
                  </button>
                ))}
              </div>
              <PartSelect m={m} />
              <button title="Unfold everything" onClick={() => setAll({ open: true, turn: all.turn + 1 })}>
                <ChevronsUpDown />
              </button>
              <button title="Fold everything" onClick={() => setAll({ open: false, turn: all.turn + 1 })}>
                <ChevronsDownUp />
              </button>
            </>
          )}
          <div className="spacer" />
          {project && (
            <label className="filter">
              <Search />
              <input
                aria-label="Filter phases and tasks"
                placeholder="Filter"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
              />
            </label>
          )}
          <button title="Toggle details" aria-pressed={m.inspector} onClick={() => m.showInspector(!m.inspector)}>
            <PanelRight />
          </button>
        </div>
        <div className="page">
          <Trouble m={m} />
          {scoped ? (
            <Outline
              key={all.turn}
              m={m}
              project={scoped}
              now={now}
              show={show}
              words={filter.trim().toLowerCase()}
              all={all.open}
            />
          ) : (
            <Welcome m={m} open={open} fail={fail} />
          )}
        </div>
      </section>
      {m.inspector && project && scoped && <Details m={m} project={project} scoped={scoped} now={now} />}
    </main>
  )
}
