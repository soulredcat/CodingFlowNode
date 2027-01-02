import { about } from '../project/rules.mjs'
import { aspects, nameOf } from '../project/schema.mjs'
import { isIntact } from '../project/seal.mjs'
/** @typedef {import('../project/schema.mjs').Project} Project @typedef {import('../project/schema.mjs').Entry} Entry */
/** @typedef {import('../project/schema.mjs').Check} Check */

// How well a part is built, next to the three best repositories that do the same job. This engine knows nothing about
// the map or about tasks: agents compare, and it works out the rate, so nobody can just write one down.
export const BEST = 3
// So many checks for each aspect.
export const LEAST = 3
const worth = { yes: 1, partly: 0.5, no: 0 }

// Whether a link leads into a repository at the version that was looked at. Otherwise it shows something else later.
/** @param {string} link @param {Entry} reference */
function isInside(link, { link: home = '', version = '' }) {
  try {
    const [to, from] = [new URL(link), new URL(home)]
    const path = decodeURIComponent(to.pathname) + '/'
    return (
      to.origin === from.origin &&
      to.pathname.startsWith(from.pathname.replace(/(\.git)?\/*$/, '') + '/') &&
      (path.includes(`/${version}/`) || [...to.searchParams.values()].includes(version))
    )
  } catch {
    return false
  }
}
const isAddress = (/** @type {string | undefined} */ link) => !!link && /^https:\/\/[^/]+\/./.test(link)
const placeOf = (/** @type {Entry} */ { link = '' }) => link.toLowerCase().replace(/(\.git)?\/*$/, '')

/** @param {Entry} reference */
function* faultsIn(reference) {
  const name = `"${nameOf(reference)}"`
  if (!isAddress(reference.link)) yield `${name} needs its https address in link.`
  if (!reference.version) yield `${name} needs the tag or commit that you looked at in version.`
  if (!reference.text) yield `Say in text why ${name} is comparable and one of the best.`
}

const misled = (/** @type {string} */ name, /** @type {Entry} */ reference) =>
  `${name}: the link for "${nameOf(reference)}" has to lead into ${reference.link} at ${reference.version}.`

/** @param {Check} check @param {Entry[]} references */
function* faultsOf(check, references) {
  const name = `"${check.text}"`
  // A no needs a source as well, for this project like for the others. Otherwise it is an easy way to favor somebody.
  if (!check.at && !check.note) yield `${name}: say in at or note where you looked in this project.`
  for (const reference of references) {
    const found = check.best.find((entry) => entry.reference === reference.id)
    if (!found) yield `${name} says nothing about "${nameOf(reference)}".`
    else if (!isInside(found.link ?? '', reference)) yield misled(name, reference)
  }
}

// Checks are about the part, not about what makes one repository look good. So only a few of them may be things that
// nobody else does, whether it is one of the best or this project.
/** @param {Check[]} checks @param {Entry[]} references */
function* leaningsOf(checks, references) {
  const most = Math.floor(checks.length / 3)
  for (const reference of [undefined, ...references]) {
    const alone = checks.filter(({ own, best }) => {
      const doing = best.filter(({ does }) => does !== 'no').map((entry) => entry.reference)
      return reference
        ? own === 'no' && doing.length === 1 && doing[0] === reference.id
        : own !== 'no' && !doing.length
    }).length
    const name = reference ? `"${nameOf(reference)}"` : 'this project'
    if (alone > most)
      yield `It favors ${name}: ${alone} of ${checks.length} checks are things that nobody else does. Keep at most ${most}.`
  }
}

// Why a comparison does not count.
/** @param {Project} p @param {Entry} rating @returns {string[]} */
export function doubtsAbout(p, rating) {
  const found = []
  if (!isIntact('ratings', rating)) found.push('Somebody changed it by hand.')
  const references = (rating.references ?? []).flatMap((id) => p.get('references', id) ?? [])
  const places = new Set(references.map(placeOf))
  if (places.size !== BEST || rating.references?.length !== BEST)
    found.push(`It needs exactly ${BEST} different repositories, but has ${places.size}.`)
  for (const reference of references) {
    if (!isIntact('references', reference)) found.push(`Somebody changed "${nameOf(reference)}" by hand.`)
    found.push(...faultsIn(reference))
  }
  if (!rating.technology) found.push('Say in technology what this part is built with.')
  for (const reference of references) {
    const use = rating.uses?.find((entry) => entry.reference === reference.id)
    if (!use) found.push(`Say in uses what "${nameOf(reference)}" builds this part with.`)
    else if (!isInside(use.link ?? '', reference)) found.push(misled('uses', reference))
  }
  const checks = rating.checks ?? []
  for (const aspect of aspects) {
    const own = checks.filter(({ about }) => about === aspect)
    if (own.length < LEAST) found.push(`It needs at least ${LEAST} checks about ${aspect}, but has ${own.length}.`)
    else if (!own.some((check) => weightOf(check)))
      found.push(`None of the checks about ${aspect} is something that the best repositories do.`)
  }
  for (const check of checks) found.push(...faultsOf(check, references))
  found.push(...leaningsOf(checks, references))
  return found
}

// The more of the best do something, the more it counts within its aspect.
/** @param {Check} check */
export const weightOf = (check) => check.best.reduce((sum, { does }) => sum + worth[does], 0)

/**
 * @typedef {{ rate: number, ready: number, mature: number, advanced: number }} Score
 * @typedef {{
 *   doubts: string[], score?: Score, behind: Check[], ahead: Check[],
 *   best: { reference: Entry, technology?: string, score?: Score }[]
 * }} Rate
 */
const tenths = (/** @type {number} */ value) => Math.round(value * 10 + 1e-6) / 10
// From 1 to 10 for each aspect, and their average. 10 means everything that the best do.
/** @param {Check[]} checks @param {(check: Check) => number} does @returns {Score} */
function scoreOf(checks, does) {
  const parts = aspects.map((aspect) => {
    const own = checks.filter(({ about }) => about === aspect)
    return 1 + (9 * sum(own.map((check) => weightOf(check) * does(check)))) / sum(own.map(weightOf))
  })
  const [ready, mature, advanced] = parts.map(tenths)
  return { rate: tenths(sum(parts) / parts.length), ready, mature, advanced }
}
const sum = (/** @type {number[]} */ values) => values.reduce((sum, value) => sum + value, 0)

/** @type {WeakMap<Project, Map<string, Rate>>} */
const known = new WeakMap()
// How this project and the best do, all measured the same way. Behind holds what they do better, and first what would
// raise the rate most. Ahead holds what none of them does as well.
/** @param {Project} p @param {Entry} rating @returns {Rate} */
export function rateOf(p, rating) {
  let rates = known.get(p)
  if (!rates) known.set(p, (rates = new Map()))
  const last = rates.get(rating.id)
  if (last) return last
  const doubts = doubtsAbout(p, rating)
  const checks = rating.checks ?? []
  const score = (/** @type {(check: Check) => number} */ does) =>
    doubts.length ? undefined : scoreOf(checks, does)
  const lost = (/** @type {Check} */ check) =>
    (weightOf(check) * (1 - worth[check.own])) /
    (sum(checks.filter(({ about }) => about === check.about).map(weightOf)) || 1)
  const rate = {
    doubts,
    score: score((check) => worth[check.own]),
    best: (rating.references ?? []).flatMap((id) => {
      const reference = p.get('references', id)
      if (!reference) return []
      const technology = rating.uses?.find((use) => use.reference === id)?.technology
      const does = (/** @type {Check} */ check) =>
        worth[check.best.find(({ reference }) => reference === id)?.does ?? 'no']
      return [{ reference, technology, score: score(does) }]
    }),
    behind: checks.filter(lost).sort((a, b) => lost(b) - lost(a)),
    ahead: checks.filter(({ own, best }) => best.every(({ does }) => worth[does] < worth[own])),
  }
  rates.set(rating.id, rate)
  return rate
}

const time = (/** @type {string | undefined} */ value) => (value ? Date.parse(value) : 0)
// Work on the same part that began after the last comparison and is done. The rate may be wrong since then.
/** @param {Project} p @param {Entry} rating */
export const changedBy = (p, rating) =>
  p
    .list('tasks')
    .filter(
      (task) =>
        task.status === 'done' &&
        time(task.claimed_at ?? task.done_at) > time(rating.updated_at) &&
        about([rating], task).length > 0
    )

// The average of all parts that have a rate.
/** @param {Project} p @returns {{ rated: number, score?: Score }} */
export function overall(p) {
  const scores = p.list('ratings').flatMap((rating) => rateOf(p, rating).score ?? [])
  if (!scores.length) return { rated: 0 }
  const mean = (/** @type {keyof Score} */ key) => tenths(sum(scores.map((score) => score[key])) / scores.length)
  return {
    rated: scores.length,
    score: { rate: mean('rate'), ready: mean('ready'), mature: mean('mature'), advanced: mean('advanced') },
  }
}

// Whether the one who compared also works on this part. Others may see its own work with different eyes.
/** @param {Project} p @param {Entry} rating */
export const isOwnWork = (p, rating) =>
  p.list('tasks').some((task) => !!task.agent && task.agent === rating.by && about([rating], task).length > 0)
