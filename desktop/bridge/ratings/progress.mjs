import { time } from '../project/proof.mjs'
import { isIntact } from '../project/seal.mjs'
import { worth } from './doubts.mjs'
import { measures } from './format.mjs'
import { measureOf } from './history.mjs'
import { tenths } from './score.mjs'
/** @typedef {import('../project/schema.mjs').Project} Project @typedef {import('../project/schema.mjs').Entry} Entry */
/** @typedef {import('./format.mjs').Round} Round @typedef {import('./score.mjs').Score} Score */

/**
 * @typedef {'improvement' | 'stagnation' | 'regression' | 'first' | 'different' | 'unreviewed'} Direction
 * @typedef {{ kind: Direction, by?: number, since?: string, better?: string[], worse?: string[] }} Change
 * @typedef {{
 *   commit: string, title?: string, at?: string, round?: Round, corrected: number, change?: Change
 * }} Row a commit. One that nobody rated has no round, and nobody guesses what it would have been.
 */

// What became better or worse between two results that somebody checked. Another measure says nothing about that.
/** @param {Entry} rating @param {Round} before @param {Round} round @returns {Change} */
function changeOf(rating, before, round) {
  const since = before.commit
  if (before.measure !== round.measure) return { kind: 'different', since }
  const by = tenths(round.rate - before.rate)
  const kind = by > 0 ? 'improvement' : by < 0 ? 'regression' : 'stagnation'
  // The criteria of an older measure have no names any more.
  const named = before.own && round.own && round.measure === measureOf(rating)
  if (!named) return { kind, by, since }
  const steps = (rating.checks ?? []).map(({ text }, place) => ({
    text,
    step: worth[round.own?.[place] ?? 'no'] - worth[before.own?.[place] ?? 'no'],
  }))
  const where = (/** @type {number} */ sign) => steps.filter(({ step }) => step * sign > 0).map(({ text }) => text)
  return { kind, by, since, better: where(1), worse: where(-1) }
}

// Only what the tools wrote. Nobody can add a result or a commit by hand.
/** @param {Project} p */
const commitsIn = (p) => p.list('commits').filter((commit) => isIntact('commits', commit))
const byTime = (/** @type {Row} */ a, /** @type {Row} */ b) => time(a.at) - time(b.at)

// The commits that changed a part, and those that somebody rated it for, the newest first. A rate only belongs to the
// commit that it was made for. The others stay empty.
/** @param {Project} p @param {Entry} rating @returns {Row[]} */
export function progressOf(p, rating) {
  const history = isIntact('ratings', rating) ? (rating.history ?? []) : []
  const rounds = Map.groupBy(history, ({ commit }) => commit)
  /** @type {Row[]} */
  const rows = commitsIn(p)
    .filter(({ id, parts }) => rounds.has(id) || parts?.includes(rating.id))
    .map(({ id, title, committed_at }) => ({ commit: id, title, at: committed_at, corrected: 0 }))
  // Somebody rated these somewhere else, such as in another copy of the repository.
  for (const [commit, [first]] of rounds)
    if (!rows.some((row) => row.commit === commit)) rows.push({ commit, at: first.at, corrected: 0 })
  rows.sort(byTime)
  /** @type {Round | undefined} */
  let last
  for (const row of rows) {
    const own = rounds.get(row.commit)
    const round = own?.at(-1)
    if (!own || !round) continue
    // The last result of a commit is the corrected one.
    Object.assign(row, { round, corrected: own.length - 1 })
    if (!round.reviewed_by?.length) row.change = { kind: 'unreviewed' }
    else {
      row.change = last ? changeOf(rating, last, round) : { kind: 'first' }
      last = round
    }
  }
  return rows.reverse()
}

/** @typedef {{ commit: string, title?: string, at?: string, parts: (Row & { rating: Entry })[], rated: number, score?: Score }} Commit */
// Every commit with the parts that it changed or that somebody rated for it. Its rates are the average of those.
/** @param {Project} p @param {Entry[]} ratings @returns {Commit[]} */
export function commitsOf(p, ratings) {
  /** @type {Map<string, Commit>} */
  const found = new Map()
  for (const { id, title, committed_at } of commitsIn(p))
    found.set(id, { commit: id, title, at: committed_at, parts: [], rated: 0 })
  for (const rating of ratings)
    for (const row of progressOf(p, rating)) {
      const own = found.get(row.commit) ?? { commit: row.commit, at: row.at, parts: [], rated: 0 }
      own.parts.push({ ...row, rating })
      found.set(row.commit, own)
    }
  for (const commit of found.values()) {
    const rounds = commit.parts.flatMap(({ round }) => (round?.reviewed_by?.length ? [round] : []))
    commit.rated = rounds.length
    if (rounds.length)
      commit.score = /** @type {Score} */ (
        Object.fromEntries(
          ['rate', ...measures].map((key) => [
            key,
            tenths(
              rounds.reduce((sum, round) => sum + round[/** @type {keyof Score} */ (key)], 0) / rounds.length
            ),
          ])
        )
      )
  }
  return [...found.values()].sort(byTime).reverse()
}

// What the newest checked result says, when this project became worse with it.
/** @param {Project} p @param {Entry} rating */
export function regressionOf(p, rating) {
  const row = progressOf(p, rating).find(({ round }) => round)
  return row?.change?.kind === 'regression' ? { commit: row.commit, ...row.change } : undefined
}
