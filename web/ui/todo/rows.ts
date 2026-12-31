import { phaseState, progressOf, waitsFor } from '../../../desktop/bridge/project/rules.mjs'
import { openAbout } from '../../../desktop/bridge/project/reasons.mjs'
import { currentPhase } from '../../../desktop/bridge/project/direction.mjs'
import { around, treeOf } from '../../../desktop/bridge/project/tree.mjs'
import { keyOf, type Entry, type Project } from '../../domain/work'

export type Row = {
  key: string
  section: 'roadmap' | 'tasks'
  // Tasks without a phase share a row that stands for no entry.
  entry?: Entry
  // Its position, the row that holds it, and its place among the others there.
  at: number
  up: number
  depth: number
  place: number
  // Where the rows inside this one end.
  end: number
  // Everything inside, however deep.
  phases: number
  tasks: number
  open: boolean
  stuck: boolean
}
export type Show = 'all' | 'open' | 'stuck'

// The whole plan in order: each phase with its phases and tasks, and each task with its subtasks.
export function rowsOf(project: Project): Row[] {
  const { phases, tasks, phaseOf, tasksIn } = treeOf(project)
  const rows: Row[] = []
  const inside = (row: Row): [Row['section'], Entry][] => {
    if (row.section === 'tasks')
      return (tasks.places.get(row.entry!.id)?.children ?? [])
        .filter((task) => phaseOf.get(task.id) === phaseOf.get(row.entry!.id))
        .map((task) => ['tasks', task])
    const id = row.entry?.id ?? ''
    // A subtask that belongs to another phase than its task is shown there.
    const own = (tasksIn.get(id) ?? []).filter((task) => {
      const parent = tasks.places.get(task.id)?.parent
      return !parent || phaseOf.get(parent.id) !== phaseOf.get(task.id)
    })
    const parts = id ? (phases.places.get(id)?.children ?? []) : []
    return [
      ...parts.map((part) => ['roadmap', part] as const),
      ...own.map((task) => ['tasks', task] as const),
    ].map(([section, entry]) => [section, entry])
  }
  const make = (section: Row['section'], entry: Entry | undefined, up: number, place: number): Row => ({
    key: entry ? keyOf(section, entry.id) : 'rest',
    section,
    entry,
    at: rows.length,
    up,
    place,
    depth: up < 0 ? 0 : rows[up].depth + 1,
    end: 0,
    phases: 0,
    tasks: 0,
    open: section === 'tasks' ? entry!.status !== 'done' : !!entry && phaseState(project, entry.id) !== 'done',
    stuck: section === 'tasks' && isStuck(project, entry!),
  })
  const outer = phases.order.filter((phase) => !phases.places.get(phase.id)!.depth)
  const todo: [Row['section'], Entry | undefined, number, number][] = outer
    .map((phase, place): (typeof todo)[number] => ['roadmap', phase, -1, place + 1])
    .concat(tasksIn.has('') ? [['roadmap', undefined, -1, outer.length + 1]] : [])
    .reverse()
  while (todo.length) {
    const [section, entry, up, place] = todo.pop()!
    const at = rows.push(make(section, entry, up, place)) - 1
    const parts = inside(rows[at])
    for (let i = parts.length; i--;) todo.push([...parts[i], at, i + 1])
  }
  for (let i = rows.length; i--;) {
    const row = rows[i]
    row.end = Math.max(row.end, i + 1)
    const up = rows[row.up]
    if (!up) continue
    up.end = Math.max(up.end, row.end)
    up.phases += row.phases + Number(row.section === 'roadmap')
    up.tasks += row.tasks + Number(row.section === 'tasks')
    up.open ||= row.open
    up.stuck ||= row.stuck
  }
  return rows
}

// A task that cannot go on: blocked, or waiting for something else.
function isStuck(project: Project, task: Entry) {
  if (task.status === 'done') return false
  if (task.status === 'blocked') return true
  if (openAbout(project, 'tasks', task.id).issues.some((issue) => issue.kind === 'blocker')) return true
  return task.status === 'todo' && waitsFor(project, task).length > 0
}

// The rows that are open at first: all of a small plan, or else the way to the current work.
export function openAtFirst(project: Project, rows: Row[]) {
  const way = new Set(
    around(treeOf(project).phases, currentPhase(project)?.id).map(({ id }) => keyOf('roadmap', id))
  )
  return (row: Row) => row.open && (rows.length <= 60 || way.has(row.key))
}

// What is left after the filters, with the rows around each match.
export function visible(rows: Row[], show: Show, words: string, isOpen: (row: Row) => boolean) {
  const matches = (row: Row) => !words || (!!row.entry && JSON.stringify(row.entry).toLowerCase().includes(words))
  const kept = rows.map((row) => (show === 'all' || row[show]) && matches(row))
  for (let i = rows.length; i--;) if (kept[i] && rows[i].up >= 0) kept[rows[i].up] = true
  const found: Row[] = []
  for (let i = 0; i < rows.length;) {
    if (!kept[i]) i = rows[i].end
    else {
      found.push(rows[i])
      i = isOpen(rows[i]) ? i + 1 : rows[i].end
    }
  }
  return found
}

// Outline numbers such as 2.1.3. Deep ones keep their end.
export function numberOf(rows: Row[], row: Row) {
  const places = [row.place]
  for (let up = rows[row.up]; up; up = rows[up.up]) places.unshift(up.place)
  return places.length > 5 ? '…' + places.slice(-3).join('.') : places.join('.')
}

// How far the leaf tasks inside a row are.
export const progressIn = (project: Project, rows: Row[], row: Row) =>
  progressOf(
    project,
    rows.slice(row.at + 1, row.end).flatMap(({ section, entry }) => (section === 'tasks' ? entry! : []))
  )
