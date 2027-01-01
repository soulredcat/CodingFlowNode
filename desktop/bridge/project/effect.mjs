import { time } from './proof.mjs'
/** @typedef {import('./schema.mjs').Project} Project */

const WEEK = 7 * 24 * 60 * 60 * 1000
const LATEST = 30
// Models read text in pieces of about four characters.
/** @param {number} characters */
const tokens = (characters) => Math.round(characters / 4)

/** @param {number[]} numbers */
function median(numbers) {
  const sorted = numbers.toSorted((a, b) => a - b)
  const [low, high] = [sorted[(sorted.length - 1) >> 1], sorted[sorted.length >> 1]]
  return sorted.length ? (low + high) / 2 : undefined
}

// What working with this plan was good for, as far as the file itself shows it. Nothing here is a guess about how the
// work would have gone without it.
/** @param {Project} p */
export function effectOf(p, now = Date.now()) {
  const sessions = p.list('sessions')
  const sum = (/** @type {(session: import('./schema.mjs').Entry) => number | undefined} */ part) =>
    sessions.reduce((all, session) => all + (part(session) ?? 0), 0)
  /** @param {string} kind */
  const stopped = (kind) => sum((session) => session.stopped?.[kind])
  const answers = sum((session) => session.answers)
  const ended = sessions.filter((session) => session.ended_at)
  const done = p
    .list('tasks')
    .filter((task) => task.status === 'done' && task.done_at)
    .sort((a, b) => time(b.done_at) - time(a.done_at))
  const spans = done
    .filter((task) => task.claimed_at)
    .slice(0, LATEST)
    .map((task) => time(task.done_at) - time(task.claimed_at))
  return {
    answers,
    perAnswer: answers ? tokens(sum((session) => session.size) / answers) : 0,
    wholePlan: tokens(p.size),
    duplicates: stopped('duplicate'),
    tried: p.list('notes').filter((note) => note.kind === 'tried').length,
    sessions: ended.length,
    handedOver: ended.filter((session) => session.text).length,
    unfinished: stopped('proof'),
    overwrites: stopped('overwrite'),
    failedChecks: p.list('evidence').filter((entry) => entry.result === 'failed').length,
    early: stopped('early'),
    limits: stopped('limit') + stopped('owner'),
    span: median(spans),
    lastWeek: done.filter((task) => now - time(task.done_at) < WEEK).length,
    breaks: stopped('boundary'),
    engine: stopped('engine'),
  }
}
