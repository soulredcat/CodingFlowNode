import { time } from '../project/proof.mjs'
import { about } from '../project/rules.mjs'
import { nameOf } from '../project/schema.mjs'
import { openChecks, planDoubts } from './doubts.mjs'
import { regressionOf } from './progress.mjs'
import { rateOf, tenths } from './score.mjs'
/** @typedef {import('../project/schema.mjs').Project} Project @typedef {import('../project/schema.mjs').Entry} Entry */
/** @typedef {import('./format.mjs').Check} Check @typedef {import('./format.mjs').Level} Level */

// Other repositories go on as well, so a comparison does not last forever.
export const DAYS = 180
const DAY = 24 * 60 * 60 * 1000

// Work on the same part that began after the last comparison and is done. The rate may be wrong since then.
/** @param {Project} p @param {Entry} rating */
export const changedBy = (p, rating) =>
  p
    .list('tasks')
    .filter(
      (task) =>
        task.status === 'done' &&
        time(task.claimed_at ?? task.done_at) > time(rating.rated_at) &&
        about([rating], task).length > 0
    )

// Why a rate says nothing about the project of today.
/** @param {Project} p @param {Entry} rating @returns {string[]} */
export function agedBy(p, rating, now = Date.now()) {
  const found = []
  if (rating.moved_to) found.push(`Its code changed by commit ${rating.moved_to.slice(0, 7)}.`)
  for (const task of changedBy(p, rating)) found.push(`${task.id} "${nameOf(task)}" changed it since.`)
  if (now - time(rating.rated_at) > DAYS * DAY) found.push(`The comparison is older than ${DAYS} days.`)
  return found
}

// Whether an agent had a hand in the comparison or in the part itself. Nobody reviews their own work.
/** @param {Project} p @param {Entry} rating @param {string} agent */
export const isAuthor = (p, rating, agent) => !!rating.authors?.includes(agent) || rating.by === agent
/** @param {Project} p @param {Entry} rating @param {string | undefined} agent */
export const worksOn = (p, rating, agent) =>
  p.list('tasks').some((task) => !!agent && task.agent === agent && about([rating], task).length > 0)

/**
 * @typedef {{ check: Check, who: string, does: Level }} Point an answer about this project (own) or a repository
 * @typedef {Point & { second: import('./format.mjs').Second }} Dispute
 * @typedef {'criteria' | 'repositories'} Choice
 */
// What somebody else says about the comparison. An answer about this project only counts for the commit that it is
// about. The repositories stay at their version, so the answers about them stay good.
/** @param {Project} p @param {Entry} rating */
export function reviewOf(p, rating) {
  const counts = (/** @type {{ by: string } | undefined} */ second) => !!second && !isAuthor(p, rating, second.by)
  const answers = new Map(rating.review?.answers.map((answer) => [answer.text, answer]))
  /** @type {Point[]} */
  const open = []
  /** @type {Dispute[]} */
  const disputes = []
  const reviewers = new Set()
  let agreed = 0
  for (const check of rating.checks ?? []) {
    const found = answers.get(check.text)
    const points = [
      {
        point: { check, who: 'own', does: check.own ?? 'no' },
        second: found?.own?.commit === rating.commit ? found?.own : undefined,
      },
      ...check.best.map(({ reference, does }) => ({
        point: { check, who: reference, does },
        second: found?.best.find((entry) => entry.reference === reference),
      })),
    ]
    for (const { point, second } of points) {
      if (!second || !counts(second)) open.push(point)
      else {
        reviewers.add(second.by)
        if (second.does === point.does) agreed++
        else disputes.push({ ...point, second })
      }
    }
  }
  const choices = /** @type {Choice[]} */ (['criteria', 'repositories'])
  const verdict = (/** @type {Choice} */ key) => {
    const found = rating.review?.[key]
    return counts(found) ? found : undefined
  }
  const unfair = choices.flatMap((key) => {
    const found = verdict(key)
    return found?.fair === 'no' ? [{ key, ...found }] : []
  })
  return {
    open,
    disputes,
    unfair,
    agreed,
    undecided: choices.filter((key) => !verdict(key)),
    reviewers: /** @type {string[]} */ ([...reviewers]),
  }
}

/** @typedef {'active' | 'unreviewed' | 'disputed' | 'outdated' | 'planned' | 'invalid'} Standing */
// How far a rate can be trusted right now. Only an active one counts for the project.
/** @param {Project} p @param {Entry} rating @returns {Standing} */
export function standingOf(p, rating, now = Date.now()) {
  if (rateOf(p, rating).doubts.length)
    return openChecks(rating).length && !planDoubts(p, rating).length ? 'planned' : 'invalid'
  if (agedBy(p, rating, now).length) return 'outdated'
  const { open, disputes, unfair, undecided } = reviewOf(p, rating)
  if (disputes.length || unfair.length) return 'disputed'
  return open.length || undecided.length ? 'unreviewed' : 'active'
}

// The average of all parts whose rate counts now, and how many there are of each kind.
/** @param {Project} p */
export function overall(p, now = Date.now()) {
  /** @type {Record<Standing, number>} */
  const counts = { active: 0, unreviewed: 0, disputed: 0, outdated: 0, planned: 0, invalid: 0 }
  const scores = p.list('ratings').flatMap((rating) => {
    const standing = standingOf(p, rating, now)
    counts[standing]++
    return standing === 'active' ? (rateOf(p, rating).score ?? []) : []
  })
  if (!scores.length) return { counts }
  const mean = (/** @type {keyof import('./score.mjs').Score} */ key) =>
    tenths(scores.reduce((sum, score) => sum + score[key], 0) / scores.length)
  const [rate, ready, mature] = [mean('rate'), mean('ready'), mean('mature')]
  return { counts, score: { rate, ready, mature, advanced: mean('advanced'), innovation: mean('innovation') } }
}

// What a rate needs next, for the list of gaps in the plan.
/** @param {Project} p @param {Entry} rating */
export function gapIn(p, rating) {
  const standing = standingOf(p, rating)
  if (standing === 'invalid') return 'Does not count: ' + rateOf(p, rating).doubts[0]
  if (standing === 'planned') return 'Its criteria are fixed, but nobody has answered all of them with rate'
  if (standing === 'outdated') return agedBy(p, rating)[0] + ' Answer its criteria again with rate'
  if (standing === 'unreviewed') return 'Does not count until somebody else checks it with rate_review'
  if (standing === 'disputed')
    return 'Its review came to another answer. Correct it with rate, or let the owner decide'
  const worse = regressionOf(p, rating)
  if (!worse) return ''
  const what = worse.worse?.length ? ': ' + worse.worse.map((text) => `"${text}"`).join(', ') : ''
  return `Regression: commit ${worse.commit.slice(0, 7)} took ${Math.abs(worse.by ?? 0)} from its rate${what}`
}
