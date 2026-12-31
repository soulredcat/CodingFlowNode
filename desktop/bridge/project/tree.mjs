/** @typedef {import('./schema.mjs').Project} Project @typedef {import('./schema.mjs').Entry} Entry */
/** @typedef {{ entry: Entry, at: number, depth: number, number: string, parent?: Entry, children: Entry[], below: number }} Place */
/** @typedef {{ order: Entry[], places: Map<string, Place> }} Outline */

// Phases hold phases and tasks hold tasks, as deep as a plan needs. Entries come in the order of the file, each one
// followed by what it holds. A file from elsewhere may lead in circles, so one entry of a circle starts it.
/** @param {Entry[]} entries @returns {Outline} */
function outline(entries) {
  const known = new Map(entries.map((entry) => [entry.id, entry]))
  /** @type {Map<string, Place>} */
  const places = new Map()
  const held = Map.groupBy(entries, (entry) => (known.has(entry.parent ?? '') ? entry.parent : ''))
  /** @type {Entry[]} */
  const order = []
  /** @param {Entry[]} starts */
  let first = 0
  const visit = (starts) => {
    /** @type {[Entry, number, string, Entry | undefined][]} */
    const todo = starts
      .map((entry, i) => /** @type {any} */ ([entry, 0, String(first + i + 1), undefined]))
      .reverse()
    first += starts.length
    while (todo.length) {
      const [entry, depth, number, parent] = todo.pop() ?? []
      if (!entry) continue
      const children = (held.get(entry.id) ?? []).filter((child) => !places.has(child.id) && child !== entry)
      places.set(entry.id, {
        entry,
        at: order.length,
        depth: depth ?? 0,
        number: number ?? '',
        parent,
        children,
        below: 0,
      })
      order.push(entry)
      for (let i = children.length; i--;) todo.push([children[i], (depth ?? 0) + 1, `${number}.${i + 1}`, entry])
    }
  }
  visit(held.get('') ?? [])
  for (const entry of entries) if (!places.has(entry.id)) visit([entry])
  for (const { id } of order.toReversed()) {
    const place = /** @type {Place} */ (places.get(id))
    place.below = place.children.reduce((sum, child) => sum + 1 + (places.get(child.id)?.below ?? 0), 0)
  }
  return { order, places }
}

/**
 * @typedef {{
 *   phases: Outline, tasks: Outline, phaseOf: Map<string, string>, tasksIn: Map<string, Entry[]>,
 *   evidence: Map<string, Entry[]>, results: Map<string, Entry[]>, states: Map<string, 'planned' | 'active' | 'gate' | 'done'>, flaws: Map<string, string[]>,
 *   closed?: Closed[]
 * }} Tree
 * @typedef {{ place: number, phase: Entry, gate: Entry }} Closed
 */
/** @type {WeakMap<Project, Tree>} */
const trees = new WeakMap()

// The hierarchy of a project. A project that was read never changes, so this is worked out once.
/** @param {Project} p @returns {Tree} */
export function treeOf(p) {
  let tree = trees.get(p)
  if (tree) return tree
  const [phases, tasks] = [outline(p.list('roadmap')), outline(p.list('tasks'))]
  // A subtask belongs to the phase of its task unless it names another one.
  /** @type {Map<string, string>} */
  const phaseOf = new Map()
  for (const task of tasks.order) {
    const phase = task.phase ?? phaseOf.get(tasks.places.get(task.id)?.parent?.id ?? '')
    if (phase && phases.places.has(phase)) phaseOf.set(task.id, phase)
  }
  // Evidence by task, and by the phase that it is about.
  /** @type {Map<string, Entry[]>[]} */
  const [evidence, results] = [new Map(), new Map()]
  /** @param {Map<string, Entry[]>} places @param {string} id @param {Entry} entry */
  const add = (places, id, entry) => {
    const known = places.get(id)
    if (known) known.push(entry)
    else places.set(id, [entry])
  }
  for (const entry of p.list('evidence')) {
    for (const id of entry.tasks ?? []) add(evidence, id, entry)
    if (entry.phase) add(results, entry.phase, entry)
  }
  const tasksIn = Map.groupBy(tasks.order, (task) => phaseOf.get(task.id) ?? '')
  trees.set(
    p,
    (tree = { phases, tasks, phaseOf, tasksIn, evidence, results, states: new Map(), flaws: new Map() })
  )
  return tree
}

// An entry and everything that holds it, from the inside out.
/** @param {Outline} outline @param {string} [id] @returns {Entry[]} */
export function around({ places }, id) {
  const found = []
  for (let place = places.get(id ?? ''); place; place = places.get(place.parent?.id ?? '')) found.push(place.entry)
  return found
}

// An entry and everything inside it.
/** @param {Outline} outline @param {string} id @returns {Entry[]} */
export function inside({ order, places }, id) {
  const place = places.get(id)
  if (!place) return []
  return order.slice(place.at, place.at + place.below + 1)
}

// All tasks of a phase and of the phases inside it.
/** @param {Project} p @param {string} phase @returns {Entry[]} */
export function tasksOf(p, phase) {
  const { phases, tasksIn } = treeOf(p)
  return inside(phases, phase).flatMap(({ id }) => tasksIn.get(id) ?? [])
}

// The goal of a phase, or of the closest phase around it that names one.
/** @param {Project} p @param {string} [phase] @returns {string | undefined} */
export const goalOf = (p, phase) => around(treeOf(p).phases, phase).find((entry) => entry.goal)?.goal
