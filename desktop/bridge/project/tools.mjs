import { Agent } from './agent.mjs'
import { briefing, context, page, short } from './context.mjs'
import { nameOf, sections } from './schema.mjs'
import { covers, gatesAfter, missingFor, presenceOf, problemsOf, readyTasks, stateOf, waitsFor } from './rules.mjs'
import { Store, put, remove, verify } from './store.mjs'

const line = { type: 'string' }
const lines = { type: 'array', items: line }
const part = { enum: Object.keys(sections), description: 'Part of the project' }
const describe = ([name, { about, fields }]) => {
  const kinds = Object.entries(fields).map(([key, kind]) => {
    if (Array.isArray(kind)) return `${key}: ${kind.join('|')}`
    return (
      { line: key, text: key, steps: key + ': [{text, done}]' }[kind] ?? `${key}: ${kind.replace('@', 'ID in ')}`
    )
  })
  return `${name} (${kinds.join(', ')}). ${about}`
}
const evidence = {
  type: 'array',
  description:
    'What shows the result: {title, kind: test|commit|benchmark|review|other, result: passed|failed|info, gate, ref, text}',
  items: { type: 'object' },
}
const tool = (name, description, properties = {}, required = [], reads = false) => ({
  name,
  description,
  annotations: { readOnlyHint: reads, destructiveHint: name === 'project_remove' },
  inputSchema: { type: 'object', additionalProperties: false, required, properties },
})

export const tools = [
  tool(
    'project_start',
    'Start here in every session. Announces you and returns the goals, rules, stages, open problems, tasks that are ready and what the last sessions left for you.',
    { role: line, doing: line }
  ),
  tool(
    'project_context',
    'Everything recorded about one task or some symbols of the code map: rules, boundaries, responsibilities, gates, decisions, memory, issues and other agents at work there.',
    { task: line, nodes: lines },
    [],
    true
  ),
  tool(
    'project_list',
    'Read entries of one part, with filters. Pass more as after.',
    {
      part,
      id: line,
      where: { type: 'object', description: 'Fields and values, such as {"status": "open"}' },
      text: line,
      task: line,
      node: line,
      after: line,
    },
    ['part'],
    true
  ),
  tool(
    'project_save',
    'Add an entry, or change fields of the one with this id. null clears a field. Parts and fields:\n' +
      Object.entries(sections)
        .filter(([name]) => !['agents', 'sessions'].includes(name))
        .map(describe)
        .join('\n'),
    { part, id: line, fields: { type: 'object' } },
    ['part', 'fields']
  ),
  tool('project_remove', 'Remove an entry that nothing else names.', { part, id: line }, ['part', 'id']),
  tool(
    'task_claim',
    'Take a task so that no other agent works on it. Without an id you get the next one that is ready, or the next one within node, such as the folder of one app. take_over takes it from another agent or reopens it.',
    { id: line, node: line, take_over: { type: 'boolean' } }
  ),
  tool(
    'task_report',
    'Report on a task: finished steps by number, evidence and a new status. "done" needs every step, every subtask and passed evidence for every gate.',
    {
      id: line,
      status: { enum: ['todo', 'doing', 'review', 'blocked', 'done'] },
      steps: { type: 'array', items: { type: 'integer' }, description: 'Numbers of the finished steps, from 1' },
      evidence,
    },
    ['id']
  ),
  tool(
    'project_check',
    'List what needs attention: blockers, abandoned tasks, failed checks, closed gates and broken links.',
    {},
    [],
    true
  ),
  tool(
    'project_end',
    'End your session. Say what you did and what the next agent should do first.',
    { summary: line, next: line },
    ['summary']
  ),
]

export function open(path, name, readMap) {
  const store = new Store(path)
  const me = new Agent(store, name)

  const taskIn = (project, id) => {
    const task = project.get('tasks', id)
    if (!task) throw Error(`tasks has no "${id}".`)
    return task
  }
  // An agent that works on a task keeps it until it gives it back.
  const heldByOther = (project, task) => {
    if (task.status !== 'doing' || !task.agent || task.agent === me.id) return ''
    const agent = project.get('agents', task.agent)
    const seen = agent?.seen_at ? `, last seen ${agent.seen_at}` : ''
    return `${agent ? nameOf(agent) : task.agent} works on it (${agent ? presenceOf(agent) : 'unknown'}${seen}).`
  }
  const view = (data) => store.view(data)

  const calls = {
    project_start({ role, doing }) {
      store.change((data) => me.join(data, { role, text: doing }))
      return briefing(store.read(), me)
    },

    async project_context({ task, nodes }) {
      if (!task && !nodes?.length) throw Error('Name a task or some nodes.')
      const project = store.read()
      const item = task && taskIn(project, task)
      return context(project, { task: item, nodes }, await readMap([...(item?.nodes ?? []), ...(nodes ?? [])]))
    },

    project_list({ part, id, where = {}, text = '', task, node, after }) {
      const words = text.toLowerCase()
      const entries = store
        .read()
        .list(part)
        .filter((entry) => id === undefined || entry.id === id)
        .filter((entry) => Object.entries(where).every(([key, value]) => entry[key] === value))
        .filter((entry) => !task || entry.tasks?.includes(task))
        .filter(
          (entry) => !node || (part === 'nodes' ? [entry.id] : (entry.nodes ?? [])).some((at) => covers(node, at))
        )
        .filter((entry) => !words || JSON.stringify(entry).toLowerCase().includes(words))
      return page(entries, after)
    },

    project_save({ part, id, fields }) {
      if (['agents', 'sessions'].includes(part))
        throw Error(`The tools fill in ${part}. Use project_start and project_end.`)
      if (part === 'nodes' && !id) throw Error('Use the ID of the symbol in the code map as id.')
      return me.change((data, project) => {
        if (part === 'tasks') {
          if ('claimed_at' in fields || 'agent' in fields) throw Error('Use task_claim to take a task.')
          if (project.get('tasks', id) && 'status' in fields) throw Error('Use task_report to change the status.')
          if (fields.status === 'doing') throw Error('Add the task first, then use task_claim.')
        }
        const entry = put(data, part, id, fields, me.id)
        verify(data, part, entry)
        if (part === 'tasks' && fields.status === 'done') finish(view(data), entry.id)
        return { saved: short(entry) }
      })
    },

    project_remove({ part, id }) {
      return me.change((data) => {
        remove(data, part, id)
        return { removed: id }
      })
    },

    task_claim({ id, node, take_over }) {
      return me.change((data, project) => {
        const within = (task) => !node || task.nodes?.some((part) => covers(node, part))
        const task = id === undefined ? readyTasks(project).find(within) : taskIn(project, id)
        if (!task)
          throw Error(
            `No task is ready${node ? ' in ' + node : ''}. Use project_check to see what holds them back.`
          )
        if (!take_over) {
          const holder = heldByOther(project, task)
          if (holder) throw Error(holder + ' Choose another task, or use take_over if it was abandoned.')
          if (task.status === 'done') throw Error('This task is done. Use take_over to reopen it.')
        }
        const reasons = waitsFor(project, task)
        if (reasons.length) throw Error('This task cannot start yet. ' + reasons.join(' '))
        const again = task.status === 'doing' && task.agent === me.id
        const claimed_at = again ? undefined : new Date().toISOString()
        put(data, 'tasks', task.id, { status: 'doing', agent: me.id, claimed_at })
        me.touch(data, task.id)
        return {
          claimed: short({ ...task, status: 'doing', agent: me.id }),
          next: 'Read project_context for this task.',
        }
      })
    },

    task_report({ id, status, steps = [], evidence = [] }) {
      return me.change((data, project) => {
        const task = taskIn(project, id)
        const holder = heldByOther(project, task)
        if (holder) throw Error(holder + ' Use task_claim with take_over first.')
        const list = structuredClone(task.steps ?? [])
        for (const number of steps) {
          if (!list[number - 1]) throw Error(`Task ${id} has ${list.length} steps, but not number ${number}.`)
          list[number - 1].done = true
        }
        for (const item of evidence)
          verify(data, 'evidence', put(data, 'evidence', undefined, { ...item, tasks: [id] }, me.id))
        const before = new Set(readyTasks(project).map((entry) => entry.id))
        const fields = { status, steps: steps.length ? list : undefined }
        // Work that starts without a claim still belongs to somebody.
        if (status === 'doing' && task.status !== 'doing')
          Object.assign(fields, { agent: me.id, claimed_at: new Date().toISOString() })
        put(data, 'tasks', id, fields)
        me.touch(data, id)
        const after = view(data)
        if (status === 'done') finish(after, id)
        const now = after.get('tasks', id)
        const gates = gatesAfter(after, now.stage).filter(
          (gate) => stateOf(after, gate, { stage: now.stage }) !== 'passed'
        )
        return {
          task: short(now),
          ...(status !== 'done' && { missing: missingFor(after, now) }),
          now_ready: readyTasks(after)
            .filter((entry) => !before.has(entry.id))
            .map(({ id, title }) => ({ id, title })),
          ...(status === 'done' && now.stage && gates.length && { stage_gates: gates.map(short) }),
        }
      })
    },

    project_check: () => ({ attention: problemsOf(store.read()) }),

    project_end({ summary, next }) {
      const answer = me.change((data) => {
        put(data, 'sessions', me.session, { text: summary, next })
        const open = data.tasks?.filter((task) => task.agent === me.id && task.status === 'doing') ?? []
        return { ended: me.session, still_yours: open.map(({ id, title }) => ({ id, title })) }
      })
      me.leave()
      return answer
    },
  }

  function finish(project, id) {
    const missing = missingFor(project, taskIn(project, id))
    if (missing.length) throw Error('This task is not done yet. ' + missing.join(' '))
  }
  return { call: (name, args) => calls[name](args), close: () => me.leave() }
}
