import { doubtsAbout, onlyOne, referencesOf, weightOf, worth } from './doubts.mjs'
import { INNOVATION, aspects } from './format.mjs'
/** @typedef {import('../project/schema.mjs').Project} Project @typedef {import('../project/schema.mjs').Entry} Entry */
/** @typedef {import('./format.mjs').Check} Check */

// How well a part is built, next to the three best repositories that do the same job. This engine knows nothing about
// the map or about tasks: agents compare, and it works out the rate, so nobody can just write one down.
/**
 * @typedef {{ rate: number, ready: number, mature: number, advanced: number, innovation: number }} Score
 * @typedef {{
 *   doubts: string[], score?: Score, behind: Check[], ahead: Check[], ideas: Check[],
 *   best: { reference: Entry, technology?: string, score?: Score }[]
 * }} Rate
 */
const sum = (/** @type {number[]} */ values) => values.reduce((sum, value) => sum + value, 0)
export const tenths = (/** @type {number} */ value) => Math.round(value * 10 + 1e-6) / 10

// Three things that nobody else does are worth a 10. This stays out of the rate, because it cannot be compared: the
// others do not fail at something that nobody expected of them.
const STEP = 3
/** @param {Check[]} checks @param {string} who */
const noveltyOf = (checks, who) =>
  tenths(1 + Math.min(9, STEP * sum(checks.map(onlyOne).map((only) => (only.who === who ? only.much : 0)))))

// From 1 to 10 for each aspect, and their average. 10 means everything that the best do.
/** @param {Check[]} checks @param {string} who @param {(check: Check) => number} does @returns {Score} */
function scoreOf(checks, who, does) {
  const parts = aspects.map((aspect) => {
    const own = checks.filter(({ about }) => about === aspect)
    return 1 + (9 * sum(own.map((check) => weightOf(check) * does(check)))) / sum(own.map(weightOf))
  })
  const [ready, mature, advanced] = parts.map(tenths)
  return { rate: tenths(sum(parts) / parts.length), ready, mature, advanced, innovation: noveltyOf(checks, who) }
}

/** @type {WeakMap<Project, Map<string, Rate>>} */
const known = new WeakMap()
// How this project and the best do, all measured the same way. Behind holds what they do better, and first what would
// raise the rate most. Ahead holds what none of them does as well, and ideas what only some of them do.
/** @param {Project} p @param {Entry} rating @returns {Rate} */
export function rateOf(p, rating) {
  let rates = known.get(p)
  if (!rates) known.set(p, (rates = new Map()))
  const last = rates.get(rating.id)
  if (last) return last
  const doubts = doubtsAbout(p, rating)
  const checks = rating.checks ?? []
  const own = (/** @type {Check} */ check) => worth[check.own ?? 'no']
  const score = (/** @type {string} */ who, /** @type {(check: Check) => number} */ does) =>
    doubts.length ? undefined : scoreOf(checks, who, does)
  const lost = (/** @type {Check} */ check) =>
    (weightOf(check) * (1 - own(check))) /
    (sum(checks.filter(({ about }) => about === check.about).map(weightOf)) || 1)
  const missing = checks.filter((check) => check.own && lost(check)).sort((a, b) => lost(b) - lost(a))
  const rate = {
    doubts,
    score: score('own', own),
    best: referencesOf(p, rating).map((reference) => {
      const technology = rating.uses?.find((use) => use.reference === reference.id)?.technology
      const does = (/** @type {Check} */ check) =>
        worth[check.best.find((entry) => entry.reference === reference.id)?.does ?? 'no']
      return { reference, technology, score: score(reference.id, does) }
    }),
    behind: missing.filter(({ about }) => about !== INNOVATION),
    ideas: missing.filter(({ about }) => about === INNOVATION),
    ahead: checks.filter((check) => check.best.every(({ does }) => worth[does] < own(check))),
  }
  rates.set(rating.id, rate)
  return rate
}
