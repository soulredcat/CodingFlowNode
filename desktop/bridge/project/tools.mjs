import { dirname } from 'node:path'
import { Agent } from './agent.mjs'
import { crossedBefore, guardArchitecture, uncheckedBecause, verdicts } from './architecture.mjs'
import { closedTo } from './bounds.mjs'
import { briefing, context, page, short } from './context.mjs'
import { crossings } from './crossings.mjs'
import { directive, gapsOf, nextStep } from './direction.mjs'
import {
  covers,
  gatesAfter,
  missingFor,
  presenceOf,
  problemsOf,
  readyTasks,
  symbolsOf,
  waitsFor,
} from './rules.mjs'
import { discuss, settleReason } from './discuss.mjs'
import { finish, guardGates, guardRemoval, plain } from './guard.mjs'
import { stateOf } from './proof.mjs'
import { openAbout } from './reasons.mjs'
import { Refusal } from './refusal.mjs'
import { save } from './save.mjs'
import { nameOf, sections } from './schema.mjs'
import { Store, put, remove, verify } from './store.mjs'
import { treeOf } from './tree.mjs'
import { askFor } from '../ratings/lessons.mjs'
import { prune, rate } from '../ratings/rate.mjs'
import { rateReview } from '../ratings/reviewer.mjs'
import { Revisions } from '../ratings/revision.mjs'
import { track } from '../ratings/track.mjs'

const MOST = 500

export function open(path, name, readMap, command = 'cfn-mcp', missing = async () => []) {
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
    if (reasons.length)
      throw new Refusal(
        closedTo(project, task).length ? 'limit' : 'early',
        'This task cannot start yet. ' + reasons.join(' ')
      )
  }
  const view = (data) => store.view(data)
  // Every answer names the version of the file that it comes from.
  let revision = 0
  const read = () => {
    const project = store.read()
    revision = project.revision
    return project
  }
  const change = (edit) =>
    me.change((data, project) => {
      revision = data.revision
      return edit(data, project)
    })
  const about = async (project, task, nodes = [], given = undefined) =>
    context(project, { task, nodes }, await readMap([...(task?.nodes ?? []), ...nodes]), command, given)
  // What the map beside the project file says about the architecture.
  const look = () => crossings(store.path, read())
  // Finished work adds no link across a boundary. After that, nobody needs to know any more what was there before.
  const keepArchitecture = (data, after, id, checked) => {
    const task = after.get('tasks', id)
    guardArchitecture(after, task, checked)
    if (task.status === 'done') put(data, 'tasks', id, { crossings: null })
  }
  const problems = (project, checked) => [
    ...verdicts(project, checked)
      .filter(({ state }) => state === 'broken')
      .map(({ id, text }) => ({ section: 'architecture', id, text })),
    ...problemsOf(project),
  ]

  // Ratings belong to a commit of the repository that the agent works in, or of the one that holds the plan.
  const repo = new Revisions([process.cwd(), dirname(store.target())])
  const ratings = { change, read, view, me, missing, repo }

  const calls = {
    async project_start({ role, doing }) {
      const checked = await look()
      const seen = repo.look(store.read())
      const project = store.change((data, latest) => {
        me.join(data, { role, text: doing })
        track(data, latest, seen)
        revision = data.revision
        return view(data)
      })
      // Whoever starts again may have lost what it knew.
      me.given.clear()
      const answer = briefing(project, me, problems(project, checked))
      me.since = new Date().toISOString()
      return answer
    },

    project_context({ task, nodes }) {
      if (!task && !nodes?.length) throw Error('Name a task or some nodes.')
      const project = read()
      if (task) me.see(project, 'tasks', task)
      return about(project, task && taskIn(project, task), nodes)
    },

    project_list({ part, id, where = {}, text = '', task, node, after }) {
      const words = text.toLowerCase()
      const project = read()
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
      const answer = page(found, after)
      for (const entry of answer.entries) me.see(project, part ?? entry.part, entry.id)
      return answer
    },

    async project_save({ part, id, fields, before, entries }) {
      if (entries ? part || fields : !part || !(fields || (id && before)))
        throw Error('Pass either part and fields, or entries.')
      if (entries && (!entries.length || entries.length > MOST)) throw Error(`Pass 1 to ${MOST} entries.`)
      const items = entries ?? [{ part, id, fields, before }]
      const checked = items.some((item) => item?.fields?.status === 'done') ? await look() : undefined
      return change((data) => {
        const saved = save(data, view, me, items)
        const after = view(data)
        for (const { part, fields, entry } of saved)
          if (part === 'tasks' && fields?.status === 'done') keepArchitecture(data, after, entry.id, checked)
        // Somebody may have written down the same work in other words.
        const similar = saved.flatMap((item) =>
          (item.similar ?? []).map((other) => ({
            to: item.entry.id,
            id: other.id,
            title: nameOf(other),
            status: other.status,
          }))
        )
        const answer = saved.map(({ part, entry }) => (entry.id ? part + ' ' + entry.id : part))
        return {
          saved: entries ? answer : short(saved[0].entry),
          ...(similar.length > 0 && { similar: similar.slice(0, 10) }),
          next: nextStep(after, me.id),
        }
      })
    },

    project_remove({ part, id }) {
      return change((data, project) => {
        guardRemoval(project, part, id, me.id)
        me.unchanged(project, part, id)
        remove(data, part, id)
        if (part === 'roadmap' || part === 'gates') guardGates(project, view(data))
        if (part === 'ratings') prune(data)
        return { removed: id }
      })
    },

    async task_claim({ id, node, take_over }) {
      const checked = await look()
      const claimed = change((data, project) => {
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
          if (holder)
            throw new Refusal('duplicate', holder + ' Choose another task, or use take_over if it was abandoned.')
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
        put(data, 'tasks', task.id, {
          status: 'doing',
          agent: me.id,
          claimed_at,
          done_at: null,
          // What crossed a boundary before the work began stays known until it is done, whoever goes on with it.
          crossings: task.crossings ?? crossedBefore(checked),
        })
        me.touch(data, task.id)
        return { id: task.id, project: view(data) }
      })
      const { task, ...rest } = await about(claimed.project, taskIn(claimed.project, claimed.id), [], me.given)
      const concerned = new Set(rest.boundaries?.map(({ id }) => id))
      const broken = verdicts(claimed.project, checked).filter(
        ({ id, state }) => state === 'broken' && concerned.has(id)
      )
      return {
        claimed: task,
        next:
          'Work within what follows and within the fixed rules of project_start. Report steps, evidence and notes with task_report.' +
          (rest.ratings
            ? ' See in ratings how the best similar repositories solve this, write your own code, and answer its criteria again with rate once your work is in a commit.'
            : ''),
        ...(broken.length > 0 && { broken_already: broken.map(({ id, text }) => `${id}: ${text}`) }),
        ...rest,
      }
    },

    async task_report({ id, status, reason, steps = [], evidence = [], notes = [] }) {
      const checked = ['done', 'review'].includes(status) ? await look() : undefined
      const seen = checked && repo.look(read())
      return change((data, project) => {
        if (seen) track(data, project, seen)
        const now = new Date().toISOString()
        const task = taskIn(project, id)
        const holder = heldByOther(project, task)
        if (holder) throw new Refusal('duplicate', holder + ' Use task_claim with take_over first.')
        // The numbers of the steps, for example, may stand for something else by now.
        if (steps.length || status) me.unchanged(project, 'tasks', id)
        // Work cannot count before its turn, whether somebody claimed it or not.
        const begins = ['todo', 'blocked'].includes(task.status) && ['doing', 'review', 'done'].includes(status)
        if (begins) mayStart(project, task)
        const list = structuredClone(task.steps ?? [])
        for (const number of steps) {
          if (!list[number - 1]) throw Error(`Task ${id} has ${list.length} steps, but not number ${number}.`)
          list[number - 1].done = true
        }
        for (const [part, items] of Object.entries({ evidence, notes }))
          for (const item of items)
            verify(data, part, put(data, part, undefined, { ...plain(item), tasks: [id] }, me.id))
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
        if (status) fields.done_at = status === 'done' ? (task.done_at ?? now) : null
        // Work that starts without a claim still belongs to somebody.
        if (begins || (status === 'done' && !task.agent)) fields.agent = me.id
        if (status === 'doing' && task.status !== 'doing') Object.assign(fields, { agent: me.id, claimed_at: now })
        put(data, 'tasks', id, fields)
        me.touch(data, id)
        const after = view(data)
        if (status === 'done') finish(after, 'tasks', id)
        const latest = after.get('tasks', id)
        const unchecked = checked && uncheckedBecause(checked, latest)
        if (checked) keepArchitecture(data, after, id, checked)
        const phase = treeOf(after).phaseOf.get(id)
        const gates = phase
          ? gatesAfter(after, phase).filter((gate) => stateOf(after, gate, { phase }) !== 'passed')
          : []
        const compare = askFor(after, latest)
        return {
          task: short(latest),
          ...(compare && { compare }),
          ...(unchecked && { architecture: unchecked }),
          ...(status !== 'done' && { missing: missingFor(after, latest) }),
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
      return change((data) => {
        const { discussion, ...rest } = discuss(data, view, me.id, given)
        for (const id of discussion.tasks ?? []) me.touch(data, id)
        const { messages = [], ...entry } = short(discussion)
        return { discussion: { ...entry, messages: messages.length }, ...rest, next: nextStep(view(data), me.id) }
      })
    },

    rate: (given) => rate(ratings, given),

    rate_review: (given) => rateReview(ratings, given),

    async project_check() {
      const checked = await look()
      const project = read()
      return {
        next: nextStep(project, me.who(project.list('agents'))),
        attention: problems(project, checked),
        ...(checked.why && { architecture: 'Not checked. ' + checked.why }),
        gaps: gapsOf(project),
      }
    },

    project_end({ summary, next }) {
      const answer = change((data) => {
        put(data, 'sessions', me.session, { text: summary, next })
        const open = data.tasks?.filter((task) => task.agent === me.id && task.status === 'doing') ?? []
        return { ended: me.session, still_yours: open.map(({ id, title }) => ({ id, title })) }
      })
      me.leave()
      return answer
    },
  }
  return {
    call: async (tool, args) => {
      const tell = (text) => {
        me.answers++
        me.size += text.length
        return text
      }
      try {
        const answer = await calls[tool](args)
        return tell(JSON.stringify({ revision, ...answer }))
      } catch (error) {
        tell(error.message)
        if (error instanceof Refusal) me.stopped[error.kind] = (me.stopped[error.kind] ?? 0) + 1
        throw error
      }
    },
    direction() {
      const project = read()
      return directive(project, me.who(project.list('agents')))
    },
    // The owner has to see this, also when somebody stops this process right after.
    halt(kind) {
      me.stopped[kind] = (me.stopped[kind] ?? 0) + 1
      me.change(() => {})
    },
    close: () => me.leave(),
  }
}
