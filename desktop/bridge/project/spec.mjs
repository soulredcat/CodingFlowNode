import { helper } from './charter.mjs'
import { filled } from './guard.mjs'
import { sections, stances } from './schema.mjs'
import { kept } from '../ratings/format.mjs'
import { specs as ratings } from '../ratings/spec.mjs'

// The tools as agents see them.
const line = { type: 'string' }
const lines = { type: 'array', items: line }
const part = { enum: Object.keys(sections), description: 'Part of the project' }
const describe = ([name, { about, how = '', fields }]) => {
  // What the tools fill in themselves is nothing to write.
  const own = Object.entries(fields).filter(([key]) => !filled.includes(key))
  const kinds = own.map(([key, kind]) => {
    if (Array.isArray(kind)) return `${key}: ${kind.join('|')}`
    return (
      { line: key, text: key, steps: key + ': [{text, done}]' }[kind] ?? `${key}: ${kind.replace('@', 'ID in ')}`
    )
  })
  return `${name} (${kinds.join(', ')}). ${about} ${how}`.trim()
}
const evidence = {
  type: 'array',
  description:
    'What shows the result: {title, kind: test|commit|benchmark|review|other, result: passed|failed|info, gate, ref, text}',
  items: { type: 'object' },
}
const notes = {
  type: 'array',
  description:
    'What the next agent should know: {title, kind: note|tried|finding, text}. Use tried for an attempt that failed, with the reason.',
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
    helper +
      ' Start here in every session and after you lost your context. Announces you and returns what you may do, have to ask about and must never do, the next step, goals, limits, rules, phases, open problems, tasks that are ready, what changed since you were here and what the last sessions left for you.',
    { role: line, doing: line }
  ),
  tool(
    'project_context',
    'Everything recorded about one task or some symbols of the code map: rules, boundaries, responsibilities, gates, what the best similar repositories do better, decisions, notes, failed attempts, memory, issues and other agents at work there. Folders and files work as nodes too.',
    { task: line, nodes: lines },
    [],
    true
  ),
  tool(
    'project_list',
    'Read or search entries, with filters. Without part it searches all of them. Pass more as after.',
    {
      part,
      id: line,
      where: { type: 'object', description: 'Fields and values, such as {"status": "open"}' },
      text: line,
      task: line,
      node: line,
      after: line,
    },
    [],
    true
  ),
  tool(
    'project_save',
    'Add an entry, or change fields of the one with this id. null clears a field. To write a whole plan at once, pass entries: [{part, id, fields, before}] instead. They may name each other by the ids you choose, and either all are saved or none. An entry that means the same as another one is refused, and similar names tasks and issues that may be the same. You can add rules, gates, limits and architecture, but only the owner changes them. Save an entry in proposals for that. A rule of the level may waits until the owner confirms it. The part project holds name and summary, a few sentences about what the project is. Parts and fields:\n' +
      Object.entries(sections)
        .filter(([name]) => !['agents', 'sessions', 'discussions', ...kept].includes(name))
        .map(describe)
        .join('\n'),
    {
      part: { ...part, enum: ['project', ...part.enum] },
      id: line,
      fields: { type: 'object' },
      before: {
        type: 'string',
        description: 'Move the entry before the one with this id. Phases are worked on in their order.',
      },
      entries: { type: 'array', items: { type: 'object' } },
    }
  ),
  tool('project_remove', 'Remove an entry that nothing else names.', { part, id: line }, ['part', 'id']),
  tool(
    'task_claim',
    'Take a task so that no other agent works on it, and get everything recorded about it. Without an id you get the next one that is ready, or the next one within node, such as the folder of one app. take_over takes it from another agent or reopens it. already_given counts general entries that you got before in this session. project_context repeats them.',
    { id: line, node: line, take_over: { type: 'boolean' } }
  ),
  tool(
    'task_report',
    'Report on a task: finished steps by number, evidence, notes and a new status. "done" needs every step, every subtask, passed evidence that shows the result, every gate, and no new link across a boundary of the architecture. A gate with a command only believes the command itself: run cfn-mcp with --check, as project_context tells you. If a gate needs somebody else, use review and go on. "blocked" and giving it back as "todo" need a reason. Then open a discussion, so that others can help.',
    {
      id: line,
      status: { enum: ['todo', 'doing', 'review', 'blocked', 'done'] },
      steps: { type: 'array', items: { type: 'integer' }, description: 'Numbers of the finished steps, from 1' },
      reason: { type: 'string', description: 'Why it cannot be finished now' },
      evidence,
      notes,
    },
    ['id']
  ),
  tool(
    'discuss',
    'Solve a blocker or a question together with the other agents. Open a discussion with title, text and what it is about, answer in one by id, or settle it with an outcome. Say what you tried and propose one solution. With unblocks the outcome gives its blocked tasks free. Its open issues only count as fixed when evidence shows it, so pass what you checked as evidence.',
    {
      id: line,
      title: line,
      text: line,
      kind: { enum: stances },
      tasks: lines,
      issues: lines,
      phase: line,
      nodes: lines,
      outcome: line,
      unblocks: { type: 'boolean' },
      evidence,
    }
  ),
  ...ratings,
  tool(
    'project_check',
    'Check the plan: the next step, what needs attention, such as blockers, abandoned tasks, failed checks, broken boundaries and open discussions, and gaps that leave the direction unclear.',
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
