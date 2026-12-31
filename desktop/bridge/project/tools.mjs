import { Agent } from './agent.mjs'
import { briefing, context, page, short } from './context.mjs'
import { directive, gapsOf, nextStep } from './direction.mjs'
import {
  covers,
  gatesAfter,
  missingFor,
  presenceOf,
  problemsOf,
  readyTasks,
  stateOf,
  symbolsOf,
  waitsFor,
} from './rules.mjs'
import { discuss, settleReason } from './discuss.mjs'
import { openAbout } from './reasons.mjs'
import { finish, save } from './save.mjs'
import { nameOf, sections } from './schema.mjs'
import { Store, put, remove, verify } from './store.mjs'
import { treeOf } from './tree.mjs'

const MOST = 500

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
  const mayStart = (project, task) => {
    const reasons = waitsFor(project, task)
    if (reasons.length) throw Error('This task cannot start yet. ' + reasons.join(' '))
  }
  const view = (data) => store.view(data)
  const about = async (project, task, nodes = []) =>
    context(project, { task, nodes }, await readMap([...(task?.nodes ?? []), ...nodes]))

  const calls = {
    project_start({ role, doing }) {
      store.change((data) => me.join(data, { role, text: doing }))
      const answer = briefing(store.read(), me)
      me.since = new Date().toISOString()
      return answer
    },

    project_context({ task, nodes }) {
      if (!task && !nodes?.length) throw Error('Name a task or some nodes.')
      const project = store.read()
      return about(project, task && taskIn(project, task), nodes)
    },

    project_list({ part, id, where = {}, text = '', task, node, after }) {
      const words = text.toLowerCase()
      const project = store.read()
      const found = (part ? [part] : Object.keys(sections)).flatMap((section) =>
        project
          .list(section)
          .filter((entry) => id === undefined || entry.id === id)
          .filter((entry) => Object.entries(where).every(([key, value]) => entry[key] === value))
          .filter((entry) => !task || entry.tasks?.includes(task))
          .filter((entry) => !node || symbolsOf(section, entry).some((at) => covers(node, at)))
          .filter((entry) => !words || JSON.stringify(entry).toLowerCase().includes(words))
          .map((entry) => (part ? entry : { part: section, ...entry }))
      )
      return page(found, after)
    },

    project_save({ part, id, fields, before, entries }) {
      if (entries ? part || fields : !part || !(fields || (id && before)))
        throw Error('Pass either part and fields, or entries.')
      if (entries && (!entries.length || entries.length > MOST)) throw Error(`Pass 1 to ${MOST} entries.`)
      return me.change((data) => {
        const saved = save(data, view, me.id, entries ?? [{ part, id, fields, before }])
        if (!entries) return { saved: short(saved[0].entry) }
        const answer = saved.map(({ part, entry }) => (entry.id ? part + ' ' + entry.id : part))
        return { saved: answer, next: nextStep(view(data), me.id) }
      })
    },

    project_remove({ part, id }) {
      return me.change((data) => {
        remove(data, part, id)
        return { removed: id }
      })
    },

    async task_claim({ id, node, take_over }) {
      const claimed = me.change((data, project) => {
        const mine =
          id === undefined && project.list('tasks').find((task) => task.agent === me.id && task.status === 'doing')
        if (mine)
          throw Error(
            `You still work on ${mine.id} "${nameOf(mine)}". Finish it, give it back with status todo, or name the task you want.`
          )
        const within = (task) => !node || task.nodes?.some((part) => covers(node, part))
        const task = id === undefined ? readyTasks(project).find(within) : taskIn(project, id)
        if (!task)
          throw Error(
            `No task is ready${node ? ' in ' + node : ''}. ${node ? '' : nextStep(project, me.id)}`.trim()
          )
        if (!take_over) {
          const holder = heldByOther(project, task)
          if (holder) throw Error(holder + ' Choose another task, or use take_over if it was abandoned.')
          if (task.status === 'done') throw Error('This task is done. Use take_over to reopen it.')
        }
        mayStart(project, task)
        const again = task.status === 'doing' && task.agent === me.id
        settleReason(
          data,
          data.tasks.find((entry) => entry.id === task.id),
          me.id
        )
        const claimed_at = again ? undefined : new Date().toISOString()
        put(data, 'tasks', task.id, { status: 'doing', agent: me.id, claimed_at })
        me.touch(data, task.id)
        return task.id
      })
      const project = store.read()
      const { task, ...rest } = await about(project, taskIn(project, claimed))
      return {
        claimed: task,
        next: 'Work within what follows. Report steps, evidence and notes with task_report.',
        ...rest,
      }
    },

    task_report({ id, status, reason, steps = [], evidence = [], notes = [] }) {
      return me.change((data, project) => {
        const task = taskIn(project, id)
        const holder = heldByOther(project, task)
        if (holder) throw Error(holder + ' Use task_claim with take_over first.')
        // Work cannot count before its turn, whether somebody claimed it or not.
        const begins = ['todo', 'blocked'].includes(task.status) && ['doing', 'review', 'done'].includes(status)
        if (begins) mayStart(project, task)
        const list = structuredClone(task.steps ?? [])
        for (const number of steps) {
          if (!list[number - 1]) throw Error(`Task ${id} has ${list.length} steps, but not number ${number}.`)
          list[number - 1].done = true
        }
        for (const [part, items] of Object.entries({ evidence, notes }))
          for (const item of items) verify(data, part, put(data, part, undefined, { ...item, tasks: [id] }, me.id))
        const before = new Set(readyTasks(project).map((entry) => entry.id))
        const back = status === 'todo' && task.status !== 'todo'
        const about = openAbout(project, 'tasks', id)
        const known = !!(reason ?? task.reason) || about.issues.length + about.discussions.length > 0
        if ((back && !reason) || (status === 'blocked' && !known))
          throw Error('Say in reason why it cannot be finished now, so that the next agent knows.')
        if (['done', 'review'].includes(status))
          settleReason(
            data,
            data.tasks.find((entry) => entry.id === id),
            me.id
          )
        const fields = { status, reason, steps: steps.length ? list : undefined }
        if (back) Object.assign(fields, { agent: null, claimed_at: null })
        // Work that starts without a claim still belongs to somebody.
        if (begins) fields.agent = me.id
        if (status === 'doing' && task.status !== 'doing')
          Object.assign(fields, { agent: me.id, claimed_at: new Date().toISOString() })
        put(data, 'tasks', id, fields)
        me.touch(data, id)
        const after = view(data)
        if (status === 'done') finish(after, 'tasks', id)
        const now = after.get('tasks', id)
        const phase = treeOf(after).phaseOf.get(id)
        const gates = phase
          ? gatesAfter(after, phase).filter((gate) => stateOf(after, gate, { phase }) !== 'passed')
          : []
        return {
          task: short(now),
          ...(status !== 'done' && { missing: missingFor(after, now) }),
          now_ready: readyTasks(after)
            .filter((entry) => !before.has(entry.id))
            .map(({ id, title }) => ({ id, title })),
          ...(status === 'done' && gates.length > 0 && { phase_gates: gates.map(short) }),
          ...(evidence.some((item) => item.result === 'failed') && {
            failed:
              'If you give up on this way, save a note of the kind tried with the reason. If it is a defect, save an issue.',
          }),
          ...(status === 'blocked' &&
            !about.discussions.length && {
              discuss: 'Open a discussion about it with discuss: what you tried, and what you propose.',
            }),
          next: nextStep(after, me.id),
        }
      })
    },

    discuss(given) {
      return me.change((data) => {
        const { discussion, ...rest } = discuss(data, view, me.id, given)
        for (const id of discussion.tasks ?? []) me.touch(data, id)
        const { messages = [], ...entry } = short(discussion)
        return { discussion: { ...entry, messages: messages.length }, ...rest, next: nextStep(view(data), me.id) }
      })
    },

    project_check() {
      const project = store.read()
      return { next: nextStep(project, me.id), attention: problemsOf(project), gaps: gapsOf(project) }
    },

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
  return {
    call: (tool, args) => calls[tool](args),
    direction() {
      const project = store.read()
      return directive(project, me.who(project.list('agents')))
    },
    close: () => me.leave(),
  }
}
