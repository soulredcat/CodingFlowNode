import { plain } from './guard.mjs'
import { isSolved } from './proof.mjs'
import { openAbout } from './reasons.mjs'
import { nameOf } from './schema.mjs'
import { put, verify } from './store.mjs'

// A reason that no longer holds stays in the notes of its task.
export function settleReason(data, task, by) {
  if (!task.reason) return
  const [first] = task.reason.split('\n')
  const title = ('It was open because: ' + first).slice(0, 300)
  const text = title.endsWith(first) && first === task.reason ? undefined : task.reason
  put(data, 'notes', undefined, { title, text, tasks: [task.id] }, by)
  put(data, 'tasks', task.id, { reason: null })
}

// Open a discussion, answer in it, or settle it with an outcome.
export function discuss(
  data,
  view,
  me,
  { id, title, text, kind, outcome, unblocks, evidence = [], tasks, issues, phase, nodes }
) {
  const before = id === undefined ? undefined : view(data).get('discussions', id)
  if (id !== undefined && !before) throw Error(`discussions has no "${id}".`)
  if (!before && !(title && text))
    throw Error('A new discussion needs a title and a text that explains the problem.')
  if (!before && !tasks?.length && !issues?.length && !phase && !nodes?.length)
    throw Error('Name the tasks, issues, phase or nodes that it is about.')
  if (before && !text && !outcome) throw Error('Pass text to answer, or outcome to settle it.')
  if (before?.status === 'settled' && !text) throw Error('It is settled already. Pass text to open it again.')
  const last = before?.messages?.at(-1)
  if (outcome && !text && last?.kind === 'objection' && last.by !== me)
    throw Error('Its last message is an objection by somebody else. Answer it with text before you settle it.')
  if (unblocks && !outcome) throw Error('unblocks needs an outcome that says how the blocker was removed.')
  if (evidence.length && !unblocks)
    throw Error('evidence shows that the blocker is gone, so pass it with unblocks.')
  const at = new Date().toISOString()
  const messages = [...(before?.messages ?? []), ...(text ? [{ by: me, at, ...(kind && { kind }), text }] : [])]
  const fields = { title, tasks, issues, phase, nodes, messages, outcome: outcome ?? (text ? null : undefined) }
  const entry = put(data, 'discussions', id, { ...fields, status: outcome ? 'settled' : 'open' }, me)
  verify(data, 'discussions', entry)
  if (evidence.length && !entry.issues?.length) throw Error('Name in issues what the evidence solves.')
  for (const item of evidence)
    verify(data, 'evidence', put(data, 'evidence', undefined, { ...plain(item), issues: entry.issues }, me))
  return { discussion: entry, ...(outcome && unblocks && unblock(data, view, me, entry)) }
}

// The outcome removes the blocker. Agreeing on something does not fix it, so an issue only counts as fixed when
// evidence shows it. Tasks that nothing else holds back can go on.
function unblock(data, view, me, { issues = [], tasks = [], outcome }) {
  const last = view(data)
  const open = issues.map((id) => last.get('issues', id)).filter((issue) => issue?.status === 'open')
  const [fixed, left] = [true, false].map((solved) => open.filter((issue) => isSolved(last, issue) === solved))
  for (const { id } of fixed) put(data, 'issues', id, { status: 'fixed', fix: outcome }, me)
  const now = view(data)
  const named = issues.flatMap((id) => now.get('issues', id)?.tasks ?? [])
  const blocked = [...new Set([...tasks, ...named])]
    .map((id) => now.get('tasks', id))
    .filter((task) => task?.status === 'blocked')
  const answer = {
    unblocked: [],
    still_blocked: [],
    ...(left.length && {
      still_open: left.map((issue) => `${issue.id} "${nameOf(issue)}"`),
      advice:
        'Nothing shows yet that these issues are solved. Save passed evidence that names them in issues and set them to fixed, or set them to closed with the reason in fix if nothing had to be fixed.',
    }),
  }
  for (const task of blocked) {
    const { issues, discussions } = openAbout(now, 'tasks', task.id)
    const [other] = [...issues.filter((issue) => issue.kind === 'blocker'), ...discussions]
    if (other) answer.still_blocked.push(`${task.id} "${nameOf(task)}" by ${other.id} "${nameOf(other)}"`)
    else {
      settleReason(data, task, me)
      put(data, 'tasks', task.id, { status: 'todo', agent: null, claimed_at: null })
      answer.unblocked.push(`${task.id} "${nameOf(task)}"`)
    }
  }
  return answer
}
