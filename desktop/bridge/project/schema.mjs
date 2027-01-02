// The parts of a project file. The app, the checks and the tools for agents all follow this list, so a new part or
// field only has to be added here. A field is one of
//   line, text, time, words, steps   a short text, a long text, a date, a list of texts, a list with check marks
//   messages                         what several agents wrote to each other
//   checks, uses                     what this project and the best similar repositories do, and what they are built with
//   node, nodes                      symbols of the code map
//   @part, @part*                    one or several entries of another part
//   [a, b, c]                        one of these words, the first is assumed when it is missing
//   flag, number, fields             yes or no, a whole number, the fields of another entry
//   counts                           whole numbers with a name
export const sections = {
  goals: {
    one: 'goal',
    about: 'What the project should achieve. A sub-goal names its parent.',
    fields: { title: 'line', text: 'text', status: ['open', 'done'], parent: '@goals', criteria: 'steps' },
  },
  limits: {
    one: 'limit',
    about: 'What the project deliberately is not or does not do, and why. Nobody starts work on it.',
    fields: { title: 'line', text: 'text' },
  },
  requests: {
    one: 'request',
    about: 'What the owner asked for, with their exact words in text. A goal or tasks answer it.',
    fields: {
      title: 'line',
      text: 'text',
      status: ['open', 'done', 'dropped'],
      goal: '@goals',
      tasks: '@tasks*',
    },
  },
  roadmap: {
    one: 'phase',
    about:
      'The phases of the work, in order. A sub-phase names its parent, as deep as needed. Their state follows from their tasks, sub-phases and gates. A reason says why one is still open when its tasks do not show it.',
    fields: { title: 'line', text: 'text', parent: '@roadmap', goal: '@goals', reason: 'text' },
  },
  tasks: {
    one: 'task',
    about:
      'Work to do. A subtask names its parent, as deep as needed. What has to be done first goes into needs. A reason says why a task is blocked or was given back.',
    fields: {
      title: 'line',
      text: 'text',
      status: ['todo', 'doing', 'review', 'blocked', 'done'],
      reason: 'text',
      priority: ['normal', 'high', 'low'],
      phase: '@roadmap',
      parent: '@tasks',
      needs: '@tasks*',
      steps: 'steps',
      nodes: 'nodes',
      agent: '@agents',
      claimed_at: 'time',
      done_at: 'time',
      // The links across boundaries that were there when the work began. The tools fill this in.
      crossings: 'words',
    },
  },
  issues: {
    one: 'issue',
    about: 'Bugs, blockers, regressions, technical debt and risks, with their cause and what fixed them.',
    fields: {
      title: 'line',
      text: 'text',
      kind: ['bug', 'blocker', 'regression', 'debt', 'risk'],
      status: ['open', 'fixed', 'closed'],
      severity: ['normal', 'high', 'low'],
      cause: 'text',
      fix: 'text',
      tasks: '@tasks*',
      nodes: 'nodes',
    },
  },
  gates: {
    one: 'gate',
    about:
      'Checks that need passed evidence. A task gate holds back "done", a phase gate holds back the next phase. Without a phase or tasks a task gate applies to every task, and a phase gate to every outermost phase.',
    how: 'check holds the command that has to end well. proof says whose word counts: run is the command itself, run by the tool, other is somebody who did not do the work, reported is the agent itself. auto means run with a command and other without one.',
    fields: {
      title: 'line',
      text: 'text',
      applies: ['task', 'phase'],
      check: 'line',
      proof: ['auto', 'reported', 'other', 'run', 'owner'],
      phase: '@roadmap',
      tasks: '@tasks*',
    },
  },
  evidence: {
    one: 'evidence',
    about:
      'Commits, tests, benchmarks and reviews that show what was really done. It stays as it was written, and the newest result decides.',
    fields: {
      title: 'line',
      text: 'text',
      kind: ['test', 'commit', 'benchmark', 'review', 'other'],
      result: ['info', 'passed', 'failed'],
      ref: 'line',
      source: ['reported', 'run', 'owner'],
      gate: '@gates',
      tasks: '@tasks*',
      issues: '@issues*',
      phase: '@roadmap',
      nodes: 'nodes',
    },
  },
  rules: {
    one: 'rule',
    about:
      'How agents work in this project, and what they may do, have to ask about or never do. Without nodes a rule applies everywhere.',
    how: 'must and should say how to work. never closes the area of nodes to agents, and ask opens it for a task only after the owner agreed to a proposal. may allows something, but only once the owner has confirmed it. The strictest rule wins.',
    fields: { title: 'line', text: 'text', level: ['must', 'should', 'may', 'ask', 'never'], nodes: 'nodes' },
  },
  architecture: {
    one: 'boundary',
    about: 'How the parts fit together. With from and to, the first part must not use the second.',
    fields: { title: 'line', text: 'text', from: 'node', to: 'node' },
  },
  nodes: {
    one: 'node',
    about: 'What a symbol of the code map is responsible for. The ID is the one from the map.',
    fields: { title: 'line', text: 'text' },
  },
  ratings: {
    one: 'rating',
    about:
      'How well a part of the project is built, next to the three best repositories that do the same job. The tool rate writes them and works out the rate.',
    fields: {
      title: 'line',
      technology: 'line',
      text: 'text',
      references: '@references*',
      uses: 'uses',
      checks: 'checks',
      tasks: '@tasks*',
      nodes: 'nodes',
    },
  },
  references: {
    one: 'reference',
    about:
      'The similar repositories that ratings compare with, each at a fixed version. The tool rate writes them.',
    fields: { title: 'line', text: 'text', link: 'line', version: 'line', stars: 'number' },
  },
  proposals: {
    one: 'proposal',
    about:
      'Changes that wait for the owner, because agents cannot make them: to rules, gates, limits, boundaries, the words of a request or the criteria of a goal, and moving work past a gate.',
    how: 'part and entry name what should change, change holds the new fields, before moves it, removes takes it away, and text says why. rule asks to work on the task in entry although a rule of the level ask covers it.',
    fields: {
      title: 'line',
      text: 'text',
      status: ['open', 'accepted', 'declined'],
      part: 'line',
      entry: 'line',
      change: 'fields',
      before: 'line',
      removes: 'flag',
      rule: '@rules',
      answer: 'text',
    },
  },
  decisions: {
    one: 'decision',
    about: 'Engineering decisions and the reasons for them.',
    fields: {
      title: 'line',
      text: 'text',
      why: 'text',
      status: ['accepted', 'proposed', 'replaced'],
      replaces: '@decisions',
      tasks: '@tasks*',
      nodes: 'nodes',
    },
  },
  notes: {
    one: 'note',
    about:
      'What happened during the work. The kind tried is an attempt that failed, with the reason, so that nobody repeats it.',
    fields: {
      title: 'line',
      text: 'text',
      kind: ['note', 'tried', 'finding'],
      tasks: '@tasks*',
      issues: '@issues*',
      nodes: 'nodes',
    },
  },
  discussions: {
    one: 'discussion',
    about:
      'Questions and blockers that agents solve together. Each one stays open until it has an outcome. The tool discuss writes them.',
    fields: {
      title: 'line',
      text: 'text',
      status: ['open', 'settled'],
      outcome: 'text',
      messages: 'messages',
      phase: '@roadmap',
      tasks: '@tasks*',
      issues: '@issues*',
      nodes: 'nodes',
    },
  },
  memory: {
    one: 'memory',
    about: 'Knowledge that later sessions need.',
    fields: { title: 'line', text: 'text', tags: 'words', tasks: '@tasks*', nodes: 'nodes' },
  },
  info: {
    one: 'fact',
    about: 'Facts about the project: its stack, commands and links.',
    fields: { title: 'line', text: 'text', kind: ['fact', 'stack', 'command', 'link'] },
  },
  agents: {
    one: 'agent',
    about: 'The coding agents at work. The tools fill this in.',
    fields: { title: 'line', text: 'text', role: 'line', seen_at: 'time', left_at: 'time' },
  },
  sessions: {
    one: 'session',
    about: 'What each session did and what comes next. The tools fill this in.',
    fields: {
      title: 'line',
      text: 'text',
      next: 'text',
      agent: '@agents',
      ended_at: 'time',
      tasks: '@tasks*',
      // What the tools refused, by kind, and how many answers they gave with how many characters.
      stopped: 'counts',
      answers: 'number',
      size: 'number',
    },
  },
}
// Every entry can carry these.
export const common = {
  created_at: 'time',
  updated_at: 'time',
  by: '@agents',
  revision: 'number',
  seal: 'line',
}
// Who changed an entry that agents must not change.
export const OWNER = 'owner'

// Every change writes the whole file, so it has to stay within what a computer reads in a moment.
export const LIMIT = 64 * 1024 * 1024
const lengths = { line: 300, text: 16000, id: 2048 }

const isText = (value, most) => typeof value === 'string' && value.trim().length > 0 && value.length <= most
const isList = (value, test) => Array.isArray(value) && value.length <= 100000 && value.every(test)
export const stances = ['comment', 'proposal', 'objection', 'agreement']
const isMessage = ({ text, by, at, kind } = {}) =>
  isText(text, 4000) &&
  (by === undefined || isText(by, lengths.id)) &&
  (at === undefined || !isNaN(Date.parse(at))) &&
  (kind === undefined || stances.includes(kind))
export const levels = ['yes', 'partly', 'no']
// What a rate is made of: can people rely on it today, has it proven itself, and how modern and capable is it.
export const aspects = ['ready', 'mature', 'advanced']
const isUse = ({ reference, technology, link } = {}) =>
  isText(reference, lengths.id) && isText(technology, lengths.line) && (link === undefined || isText(link, 1000))
const isCheck = ({ text, about, own, at, note, best } = {}) =>
  isText(text, lengths.line) &&
  aspects.includes(about) &&
  levels.includes(own) &&
  (at === undefined || isText(at, lengths.id)) &&
  (note === undefined || isText(note, 1000)) &&
  isList(best, ({ reference, does, link } = {}) => {
    return isText(reference, lengths.id) && levels.includes(does) && (link === undefined || isText(link, 1000))
  })
const isStep = (step) => isText(step?.text, 1000) && (step.done === undefined || typeof step.done === 'boolean')

// What is wrong with a value, in words that tell the writer how to fix it.
function fault(kind, value) {
  if (Array.isArray(kind)) return kind.includes(value) ? '' : 'must be one of ' + kind.join(', ')
  if (kind === 'line' || kind === 'text')
    return isText(value, lengths[kind]) ? '' : `must be a text with up to ${lengths[kind]} characters`
  if (kind === 'time')
    return isText(value, 40) && !isNaN(Date.parse(value)) ? '' : 'must be a date such as 2026-01-31T09:30:00Z'
  if (kind === 'steps')
    return isList(value, isStep) ? '' : 'must be a list of {"text": "…", "done": true or false}'
  if (kind === 'messages')
    return isList(value, isMessage) ? '' : `must be a list of {"text", "by", "at", "kind": ${stances.join('|')}}`
  if (kind === 'checks')
    return isList(value, isCheck)
      ? ''
      : `must be a list of {"text", "about": ${aspects.join('|')}, "own": ${levels.join('|')}, "at", "note", "best": [{"does": ${levels.join('|')}, "link"}]}`
  if (kind === 'uses') return isList(value, isUse) ? '' : 'must be a list of {"technology", "link"}'
  if (kind === 'flag') return typeof value === 'boolean' ? '' : 'must be true or false'
  if (kind === 'number') return Number.isSafeInteger(value) && value >= 0 ? '' : 'must be a whole number'
  if (kind === 'counts')
    return value && typeof value === 'object' && Object.values(value).every((count) => !fault('number', count))
      ? ''
      : 'must hold whole numbers'
  if (kind === 'fields')
    return value && typeof value === 'object' && !Array.isArray(value) ? '' : 'must hold fields and their values'
  if (kind === 'words' || kind === 'nodes' || kind.endsWith('*'))
    return isList(value, (item) => isText(item, lengths.id)) ? '' : 'must be a list of texts'
  return isText(value, lengths.id) ? '' : 'must be the ID of one entry'
}

// Check the fields of one entry. Unknown ones are only an error where a tool writes them.
export function check(section, entry, strict = false) {
  const fields = { ...sections[section].fields, ...common }
  const faults = Object.entries(entry).flatMap(([key, value]) => {
    if (key === 'id') return []
    if (!Object.hasOwn(fields, key))
      return strict ? [`${key} is unknown. Use ${Object.keys(sections[section].fields).join(', ')}.`] : []
    const problem = fault(fields[key], value)
    return problem ? [`${key} ${problem}.`] : []
  })
  if (faults.length) throw Error(`${section} "${entry.id ?? entry.title ?? '?'}": ${faults.join(' ')}`)
}

/**
 * @typedef {{ text: string, done?: boolean }} Step
 * @typedef {{ text: string, by?: string, at?: string, kind?: string }} Message
 * @typedef {'yes' | 'partly' | 'no'} Level
 * @typedef {{
 *   text: string, about: 'ready' | 'mature' | 'advanced', own: Level, at?: string, note?: string, best: { reference: string, does: Level, link?: string }[]
 * }} Check
 * @typedef {keyof typeof sections} Section
 * @typedef {{
 *   id: string, title?: string, text?: string, status?: string, kind?: string, priority?: string, severity?: string,
 *   level?: string, result?: string, applies?: string, parent?: string, goal?: string, phase?: string, gate?: string,
 *   agent?: string, replaces?: string, by?: string, needs?: string[], tasks?: string[], nodes?: string[],
 *   issues?: string[], cause?: string, fix?: string, reason?: string, outcome?: string, messages?: Message[],
 *   tags?: string[], steps?: Step[], criteria?: Step[], check?: string, ref?: string, why?: string, next?: string,
 *   role?: string, from?: string, to?: string, created_at?: string, updated_at?: string, claimed_at?: string,
 *   done_at?: string, seen_at?: string, left_at?: string, ended_at?: string, proof?: string, source?: string, part?: string,
 *   entry?: string, rule?: string, change?: Record<string, unknown>, before?: string, removes?: boolean, answer?: string,
 *   revision?: number, seal?: string, crossings?: string[], stopped?: Record<string, number>, answers?: number,
 *   size?: number, technology?: string, references?: string[], checks?: Check[],
 *   uses?: { reference: string, technology: string, link?: string }[], link?: string, version?: string,
 *   stars?: number
 * }} Entry
 * @typedef {{
 *   name: string, summary: string, revision: number, size: number, list: (section: Section) => Entry[],
 *   get: (section: Section, id?: string) => Entry | undefined
 * }} Project
 */

// Read a project file. Errors name the entry and the field.
/** @param {string} source @returns {Project} */
export const parse = (source) => from(load(source), source.length)

/** @param {string} source */
export function load(source) {
  try {
    return JSON.parse(source)
  } catch {
    throw Error('The project file is not valid JSON.')
  }
}

// The same for data that was read already.
/** @param {any} data @param {number} [size] how many characters the file has @returns {Project} */
export function from(data, size = 0) {
  if (data?.version !== 1 || !isText(data.project, 300))
    throw Error('A project file needs "version": 1 and a "project" name.')
  if (data.summary !== undefined && !isText(data.summary, lengths.text)) throw Error('The summary must be a text.')
  const lists = new Map()
  const places = new Map()
  for (const section of Object.keys(sections)) {
    const entries = data[section] ?? []
    if (!Array.isArray(entries)) throw Error(`${section} must be a list.`)
    const known = new Map()
    const { fields } = sections[section]
    const assumed = Object.entries(fields).filter(([, kind]) => Array.isArray(kind))
    for (const entry of entries) {
      if (!isText(entry?.id, lengths.id)) throw Error(`Every entry of ${section} needs an "id".`)
      if (known.has(entry.id)) throw Error(`${section} "${entry.id}" appears twice.`)
      check(section, entry)
      known.set(entry.id, { ...Object.fromEntries(assumed.map(([key, [first]]) => [key, first])), ...entry })
    }
    places.set(section, known)
    lists.set(section, [...known.values()])
  }
  return {
    name: data.project,
    summary: data.summary ?? '',
    revision: data.revision ?? 0,
    size,
    list: (section) => lists.get(section),
    get: (section, id) => (id === undefined ? undefined : places.get(section).get(id)),
  }
}

/** @param {Entry} entry */
export const nameOf = (entry) => entry.title ?? entry.text?.split('\n')[0].slice(0, 120) ?? entry.id
