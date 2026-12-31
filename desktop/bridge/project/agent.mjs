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
  }

  taken(entry) {
    if (!entry.pid || entry.pid === process.pid || entry.left_at) return false
    return runs(entry.pid) || Date.now() - Date.parse(entry.seen_at) < 10 * 60 * 1000
  }

  // Say that this agent is here. The first time also opens a session.
  join(data, fields = {}) {
    const agents = (data.agents ??= [])
    const now = new Date().toISOString()
    if (!this.id) {
      const base = slug(this.name)
      let id = base
      for (let number = 2; agents.some((entry) => entry.id === id && this.taken(entry)); number++)
        id = base + '-' + number
      this.id = id
    }
    const agent = put(data, 'agents', this.id, { left_at: null, title: this.name, ...fields, seen_at: now })
    agent.pid = process.pid
    if (!this.session || !data.sessions?.some((entry) => entry.id === this.session))
      this.session = put(data, 'sessions', undefined, { title: this.name, agent: this.id }).id
    return agent
  }

  // Note which tasks a session worked on.
  touch(data, task) {
    const session = data.sessions.find((entry) => entry.id === this.session)
    if (!session.tasks?.includes(task)) session.tasks = [...(session.tasks ?? []), task]
  }

  change(edit) {
    return this.store.change((data, project) => {
      this.join(data)
      return edit(data, project)
    })
  }

  // The client ended. Without a session there is nothing to close.
  leave() {
    if (!this.session) return
    this.store.change((data) => {
      const now = new Date().toISOString()
      const agent = data.agents?.find((entry) => entry.id === this.id)
      if (agent?.pid === process.pid) {
        delete agent.pid
        delete agent.text
        agent.left_at = agent.seen_at = now
      }
      const session = data.sessions?.find((entry) => entry.id === this.session)
      if (session && !session.ended_at) session.ended_at = now
    })
    this.session = undefined
  }
}
