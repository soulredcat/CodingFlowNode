import { nameOf } from '../project/schema.mjs'
import { isIntact } from '../project/seal.mjs'
import { INNOVATION, aspects, measures } from './format.mjs'
/** @typedef {import('../project/schema.mjs').Project} Project @typedef {import('../project/schema.mjs').Entry} Entry */
/** @typedef {import('./format.mjs').Check} Check */

// A part is compared with so many repositories, and so many others have to be looked at before.
export const BEST = 3
export const OTHERS = 2
// So many criteria for each measure.
export const LEAST = 3
export const worth = { yes: 1, partly: 0.5, no: 0 }

// The more of the best do something, the more it counts within its aspect.
/** @param {Check} check */
export const weightOf = (check) => check.best.reduce((sum, { does }) => sum + worth[does], 0)

// Who does something that none of the other three does: this project (own), a repository, or nobody.
/** @param {Check} check @returns {{ who?: string, much: number }} */
export function onlyOne({ own, best }) {
  const doing = [{ reference: 'own', does: own ?? 'no' }, ...best].filter(({ does }) => does !== 'no')
  return doing.length === 1 ? { who: doing[0].reference, much: worth[doing[0].does] } : { much: 0 }
}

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
const placeOf = (/** @type {{ link?: string }} */ { link = '' }) => link.toLowerCase().replace(/(\.git)?\/*$/, '')

/** @param {Project} p @param {Entry} rating @returns {Entry[]} */
export const referencesOf = (p, rating) => (rating.references ?? []).flatMap((id) => p.get('references', id) ?? [])

// Why the criteria and the repositories are not fixed yet.
/** @param {Project} p @param {Entry} rating @returns {string[]} */
export function planDoubts(p, rating) {
  const found = []
  if (!isIntact('ratings', rating)) found.push('Somebody changed it by hand.')
  const references = referencesOf(p, rating)
  const places = new Set(references.map(placeOf))
  if (places.size !== BEST || rating.references?.length !== BEST)
    found.push(`It needs exactly ${BEST} different repositories, but has ${places.size}.`)
  for (const reference of references) {
    const name = `"${nameOf(reference)}"`
    if (!isIntact('references', reference)) found.push(`Somebody changed ${name} by hand.`)
    if (!isAddress(reference.link)) found.push(`${name} needs its https address in link.`)
    if (!reference.version) found.push(`${name} needs the tag or commit that you looked at in version.`)
    if (!rating.chosen?.some((entry) => entry.reference === reference.id))
      found.push(`Say in why ${name} is comparable and one of the best for this part.`)
  }
  // Who chooses the others could choose weak ones. So the choice names what it was made from.
  if (!rating.search) found.push('Say in search where and how you looked for similar repositories.')
  const others = new Set((rating.considered ?? []).map(placeOf).filter((place) => !places.has(place)))
  if (others.size < OTHERS)
    found.push(
      `Name in considered at least ${OTHERS} other repositories that you looked at, and why they are not among the ${BEST}. It has ${others.size}.`
    )
  for (const other of rating.considered ?? [])
    if (!isAddress(other.link)) found.push(`"${other.title}" in considered needs its https address in link.`)
  if (!rating.nodes?.length) found.push('Name the part in nodes, as symbols or folders of this project.')
  const checks = rating.checks ?? []
  for (const measure of measures) {
    const own = checks.filter(({ about }) => about === measure).length
    if (own < LEAST) found.push(`It needs at least ${LEAST} criteria about ${measure}, but has ${own}.`)
  }
  for (const { text, why } of checks) if (!why) found.push(`"${text}": say in why this matters for the part.`)
  if (!rating.fixed_at) found.push('Nobody fixed its criteria before they were answered.')
  return found
}

/** @param {Entry} rating */
export const openChecks = ({ checks = [], references = [] }) =>
  checks.filter(
    ({ own, best }) => !own || references.some((id) => !best.some(({ reference }) => reference === id))
  )

// Criteria are about the part, not about what makes one repository look good. So only some of them may be things that
// nobody else does. That is what innovation asks for, so there it may be more.
/** @param {Check[]} checks @param {Entry[]} references */
function* leaningsOf(checks, references) {
  for (const innovation of [false, true]) {
    const own = checks.filter(({ about }) => (about === INNOVATION) === innovation)
    const most = Math.floor(own.length / (innovation ? 2 : 3))
    const what = `of ${own.length} criteria${innovation ? ' about ' + INNOVATION : ''}`
    for (const { id, name } of [
      { id: 'own', name: 'this project' },
      ...references.map((reference) => ({ id: reference.id, name: `"${nameOf(reference)}"` })),
    ]) {
      const alone = own.filter((check) => onlyOne(check).who === id).length
      if (alone > most)
        yield `It favors ${name}: ${alone} ${what} are things that nobody else does. Keep at most ${most}.`
    }
  }
}

// Why the answers do not count.
/** @param {Project} p @param {Entry} rating @returns {string[]} */
export function answerDoubts(p, rating) {
  const found = []
  const references = referencesOf(p, rating)
  const misled = (/** @type {string} */ name, /** @type {Entry} */ reference) =>
    `${name}: the link for "${nameOf(reference)}" has to lead into ${reference.link} at ${reference.version}.`
  if (!rating.technology) found.push('Say in technology what this part is built with.')
  for (const reference of references) {
    const use = rating.uses?.find((entry) => entry.reference === reference.id)
    if (!use) found.push(`Say in uses what "${nameOf(reference)}" builds this part with.`)
    else if (!isInside(use.link ?? '', reference)) found.push(misled('uses', reference))
  }
  const checks = rating.checks ?? []
  for (const check of checks) {
    const name = `"${check.text}"`
    if (!check.own) found.push(`${name}: say in own whether this project does it.`)
    // A no needs a source as well, for this project like for the others. Otherwise it is an easy way to favor somebody.
    else if (!check.at && !check.note) found.push(`${name}: say in at or note where you looked in this project.`)
    for (const reference of references) {
      const answer = check.best.find((entry) => entry.reference === reference.id)
      if (!answer) found.push(`${name} says nothing about "${nameOf(reference)}".`)
      else if (!isInside(answer.link ?? '', reference)) found.push(misled(name, reference))
    }
  }
  if (found.length) return found
  if (!rating.commit) found.push('It names no commit of this project.')
  for (const aspect of aspects)
    if (!checks.some((check) => check.about === aspect && weightOf(check)))
      found.push(`None of the criteria about ${aspect} is something that the best repositories do.`)
  found.push(...leaningsOf(checks, references))
  return found
}

// Why a comparison does not count.
/** @param {Project} p @param {Entry} rating @returns {string[]} */
export function doubtsAbout(p, rating) {
  const found = planDoubts(p, rating)
  return found.length ? found : answerDoubts(p, rating)
}
