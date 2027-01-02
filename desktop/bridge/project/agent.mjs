import { short } from './context.mjs'
import { Refusal } from './refusal.mjs'
import { OWNER, sections } from './schema.mjs'
import { put } from './store.mjs'

const slug = (name) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40) || 'agent'

const runs = (pid) => {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return error.code === 'EPERM'
  }
}

// One running client. It keeps its name between sessions, unless another client with that name is still at work.
export class Agent {
  constructor(store, name) {
    Object.assign(this, { store, name })
    // The version of each entry that this agent has seen, or wrote itself.
    this.seen = new Map()
    // General entries that it got since it last started, so that nobody sends them for every task.
    this.given = new Set()
    this.answers = this.size = 0
    this.stopped = {}
  }

  see(project, part, id) {
    this.seen.set(part + ' ' + id, project.get(part, id)?.revision ?? 0)
  }

  // Somebody else may have changed an entry since this agent read it. It has to see that before it writes.
  unchanged(project, part, id) {
    const entry = id === undefined ? undefined : project.get(part, id)
    const known = this.seen.get(part + ' ' + id) ?? this.joined ?? Infinity
    if (!entry || (entry.revision ?? 0) <= known) return
    const now = JSON.stringify(short(entry))
    const long = now.length > 4000
    if (!long) this.see(project, part, id)
    throw new Refusal(
      'overwrite',
      `Somebody else changed ${part} "${id}" after you read it. ${long ? 'Read it again first' : `Now it is ${now}`}. Send your change again if it still fits.`
    )
  }

  taken(entry) {
    if (!entry.pid || entry.pid === process.pid || entry.left_at) return false
    return runs(entry.pid) || Date.now() - Date.parse(entry.seen_at) < 10 * 60 * 1000
  }

  // The name that this client goes by. Somebody else may use the plain one right now.
  who(agents) {
    if (this.id) return this.id
    // Nobody works under the name of the owner.
    const base = slug(this.name) === OWNER ? OWNER + '-agent' : slug(this.name)
    let id = base
    for (let number = 2; agents.some((entry) => entry.id === id && this.taken(entry)); number++)
      id = base + '-' + number
    return id
  }

  // Say that this agent is here. The first time also opens a session.
  join(data, fields = {}) {
    const agents = (data.agents ??= [])
    const now = new Date().toISOString()
    if (!this.id) {
      const id = (this.id = this.who(agents))
      // What others did in the meantime is news.
      const last = agents.find((entry) => entry.id === id)
      this.since = last?.left_at ?? last?.seen_at
      this.joined = data.revision
    }
    const agent = put(data, 'agents', this.id, { left_at: null, title: this.name, ...fields, seen_at: now })
    agent.pid = process.pid
    if (!this.session || !data.sessions?.some((entry) => entry.id === this.session))
      this.session = put(data, 'sessions', undefined, { title: this.name, agent: this.id }).id
    return agent
  }

  // How much the tools told this agent, and what they refused. A refused change leaves no trace itself, so this is
  // written along with the next one.
  measure(data) {
    const session = data.sessions?.find((entry) => entry.id === this.session)
    if (!session) return
    Object.assign(session, { answers: this.answers, size: this.size })
    if (Object.keys(this.stopped).length) session.stopped = { ...this.stopped }
  }

  // Note which tasks a session worked on.
  touch(data, task) {
    const session = data.sessions.find((entry) => entry.id === this.session)
    if (!session.tasks?.includes(task)) session.tasks = [...(session.tasks ?? []), task]
  }

  change(edit) {
    const answer = this.store.change((data, project) => {
      this.join(data)
      const answer = edit(data, project)
      this.measure(data)
      // What it wrote itself is no surprise later.
      const { revision } = data
      for (const part of Object.keys(sections))
        for (const entry of data[part] ?? [])
          if (entry.revision === revision) this.seen.set(part + ' ' + entry.id, revision)
      return answer
    })
    this.wrote = true
    return answer
  }

  // The client ended. Without a session there is nothing to close.
  leave() {
    if (!this.session) return
    this.store.change((data) => {
      const now = new Date().toISOString()
      this.measure(data)
      const agent = data.agents?.find((entry) => entry.id === this.id)
      if (agent?.pid === process.pid) {
        delete agent.pid
        delete agent.text
        agent.left_at = agent.seen_at = now
      }
      const session = data.sessions?.find((entry) => entry.id === this.session)
      if (session && !session.ended_at) session.ended_at = now
      // A session that only looked around tells the next one nothing.
      if (!this.wrote && !session?.stopped) data.sessions = data.sessions.filter((entry) => entry !== session)
    })
    this.wrote = false
    this.session = undefined
    this.answers = this.size = 0
    this.stopped = {}
  }
}
