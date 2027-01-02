import { about } from '../project/rules.mjs'
import { aspects, nameOf } from '../project/schema.mjs'
import { Refusal } from '../project/refusal.mjs'
import { find, put, remove, verify } from '../project/store.mjs'
import { BEST, LEAST, changedBy, overall, rateOf } from './score.mjs'

const list = { type: 'array', items: { type: 'object' } }
const lines = { type: 'array', items: { type: 'string' } }
// What makes a rate worth something. The engine refuses what it can tell, and the rest is up to the one who compares.
export const honest =
  'Be honest. Measure all four repositories the same way and favor none of them, also not this project. Choose the checks for what matters in this part before you look who does well. Look just as hard in each of them, answer what the code shows and not what a README promises, and say no or partly when it is so, also about your own work. Every answer needs its source, and a no the place where you looked.'
export const spec = {
  name: 'rate',
  description: `Rate how well a part of the project is built and how good its technology is, next to the ${BEST} best repositories that do the same job. You compare, and this tool works out the rates from 1 to 10: ready (can people rely on it today: tests, releases, errors, documentation), mature (has it proven itself: old data, rare cases, years of use) and advanced (how modern and capable the technology is: algorithms, parallel work, scale). Look for repositories with the same purpose that are well kept and widely used, read their code at a fixed version, and name the ${BEST} best in references. Search again for every part, because the best for one are seldom the best for another: a project may end up with hundreds of them. Then pass at least ${LEAST} checks for each of the three aspects. What more of them do counts more, and 10 means everything that the best do. ${honest} Without arguments it lists all rates, and with only an id it reads one comparison. To update one, pass its id and the checks that changed. They replace the ones with the same text. Learn from these repositories, but write your own code.`,
  annotations: { readOnlyHint: false, destructiveHint: false },
  inputSchema: {
    type: 'object',
    additionalProperties: false,
    required: [],
    properties: {
      id: { type: 'string' },
      title: { type: 'string', description: 'The part that you rate, such as "Search"' },
      technology: { type: 'string', description: 'What this project builds it with' },
      text: { type: 'string', description: 'What the comparison shows, in a few sentences' },
      nodes: { ...lines, description: 'The part as symbols of the code map. Work on them gets this comparison.' },
      tasks: { ...lines, description: 'Tasks that make it better' },
      references: {
        ...list,
        description: `The ${BEST} best for this part, whatever other parts use: {title, link: its https address, version: the tag or commit that you read, stars, text: why it is comparable and one of the best}`,
      },
      uses: {
        ...list,
        description:
          'What each of them builds this part with, in the order of references: {technology, link: the file that shows it}',
      },
      checks: {
        ...list,
        description:
          '{text: what a good solution does, about: ready|mature|advanced, own: yes|partly|no, at: the symbol of the map that shows it, note: how this project does it or where you looked, best: [{does: yes|partly|no, link}]}. best follows the order of references. A link leads to the file that shows it, or for a no to where it would be, in that repository at that version.',
      },
    },
  },
}

const GAPS = 5
// A comparison as an agent needs it: how far the best are ahead, and where to read how they do it.
/** @param {any} p @param {any} rating */
export function lesson(p, rating, most = GAPS) {
  const { doubts, score, best, behind, ahead } = rateOf(p, rating)
  const changed = changedBy(p, rating)
  return {
    id: rating.id,
    title: nameOf(rating),
    technology: rating.technology,
    ...(doubts.length ? { does_not_count: doubts } : { score }),
    best: best.map(({ reference, technology, score }) => ({
      title: nameOf(reference),
      link: reference.link,
      version: reference.version,
      technology,
      score,
    })),
    they_do_better: behind.slice(0, most).map(({ text, about, own, best }) => ({
      check: text,
      about,
      own,
      see: best.filter(({ does, link }) => does !== 'no' && link).map(({ link }) => link),
    })),
    ...(behind.length > most && { more: behind.length - most }),
    ...(ahead.length > 0 && { ahead: ahead.map(({ text }) => text) }),
    ...(changed.length > 0 && { out_of_date: 'Changed since by ' + changed.map(({ id }) => id).join(', ') }),
  }
}

// What the comparisons say about the symbols of a task.
/** @param {any} p @param {any} task */
export const lessonsFor = (p, task) => about(p.list('ratings'), task).map((rating) => lesson(p, rating))

// Finished work on a rated part has to be compared again, by the one who knows it best.
/** @param {any} p @param {any} task */
export function askFor(p, task) {
  const ratings = about(p.list('ratings'), task).filter((rating) => changedBy(p, rating).includes(task))
  if (!ratings.length) return ''
  const names = ratings.map((rating) => `${rating.id} "${nameOf(rating)}"`).join(', ')
  return `This changed ${names}. Compare what you built with the same ${BEST} repositories, and update the checks with rate.`
}

// A repository at one version. The same one serves every rating that names it.
function referTo(data, given, me) {
  if (!given || typeof given !== 'object') throw Error('Every reference needs a title, link, version and text.')
  const { id, ...fields } = given
  if (id !== undefined) {
    if (!find(data, 'references', id)) throw Error(`references has no "${id}".`)
    return id
  }
  const same = data.references?.find(({ link, version }) => link === fields.link && version === fields.version)
  return same?.id ?? put(data, 'references', undefined, fields, me).id
}

// What agents say about the references in their order, with the names of these.
/** @param {string} what @param {any} answers @param {string[]} names */
function inOrder(what, answers, names) {
  if (!Array.isArray(answers) || answers.length !== names.length)
    throw Error(`${what} has to hold one answer for each of the ${names.length} references.`)
  return answers.map((answer, place) => ({ ...answer, reference: names[place] }))
}

// Checks with the same text take the place of older ones. What they leave out stays.
function merge(old = [], given = [], names) {
  const checks = new Map(old.map((check) => [check.text, check]))
  for (const { best, ...check } of given) {
    const last = checks.get(check.text)
    const found = best ? inOrder(`"${check.text}": best`, best, names) : (last?.best ?? [])
    checks.set(check.text, { ...last, ...check, best: found })
  }
  return [...checks.values()].map((check) => ({
    ...check,
    best: check.best.filter(({ reference }) => names.includes(reference)),
  }))
}

// Repositories that no rating names any more.
export function prune(data) {
  const used = new Set(data.ratings?.flatMap(({ references }) => references ?? []))
  for (const { id } of [...(data.references ?? [])]) if (!used.has(id)) remove(data, 'references', id)
}

// Save a comparison. One that does not count is refused, with everything that is wrong about it.
function save(data, project, view, me, { id, references, checks, uses, ...fields }) {
  const last = id === undefined ? undefined : project.get('ratings', id)
  if (id !== undefined && !last) throw Error(`ratings has no "${id}". Leave id out to add one.`)
  const twin = project.list('ratings').find((other) => !last && nameOf(other) === fields.title)
  if (twin) throw new Refusal('duplicate', `${twin.id} rates "${fields.title}" already. Pass its id to update it.`)
  me.unchanged(project, 'ratings', id)
  const names = references?.map((reference) => referTo(data, reference, me.id)) ?? last?.references ?? []
  const all = {
    ...fields,
    references: names,
    uses: uses ? inOrder('uses', uses, names) : last?.uses?.filter(({ reference }) => names.includes(reference)),
    checks: merge(last?.checks, checks, names),
  }
  const entry = put(data, 'ratings', id, all, me.id)
  verify(data, 'ratings', entry)
  prune(data)
  const after = view(data)
  const { doubts } = rateOf(after, after.get('ratings', entry.id))
  if (doubts.length) {
    const more = doubts.length > 8 ? ` There are ${doubts.length - 8} more faults.` : ''
    throw new Refusal('proof', 'This comparison does not count yet. ' + doubts.slice(0, 8).join(' ') + more)
  }
  const rating = after.get('ratings', entry.id)
  // One that does everything may be that good, or somebody did not look closely. For this project one aspect is enough.
  const { score: own, best } = rateOf(after, rating)
  const full = aspects.filter((aspect) => own?.[aspect] === 10)
  const flawless = [
    ...(full.length
      ? ['this project' + (full.length < aspects.length ? ` about ${full.join(' and ')}` : '')]
      : []),
    ...best.filter(({ score }) => score?.rate === 10).map(({ reference }) => `"${nameOf(reference)}"`),
  ]
  return {
    rated: lesson(after, rating, Infinity),
    overall: overall(after).score,
    ...(flawless.length > 0 && {
      look_again: `Nothing is missing in ${flawless.join(' and ')}. Look once more for what is missing there and what the others do, and correct or add checks when you find something.`,
    }),
  }
}

// All rates in short, the weakest first. A large project can have hundreds of parts.
/** @param {any} project */
export function inShort(project) {
  const lines = project.list('ratings').map((/** @type {any} */ rating) => {
    const { id, title, technology, score, does_not_count, out_of_date } = lesson(project, rating, 0)
    return { id, title, technology, score, does_not_count: does_not_count?.[0], out_of_date }
  })
  return lines.sort((a, b) => (a.score?.rate ?? 0) - (b.score?.rate ?? 0))
}

const SHOWN = 100
/** @param {any} project */
function summary(project) {
  const lines = inShort(project)
  return {
    overall: overall(project).score,
    repositories: project.list('references').length,
    ratings: lines.slice(0, SHOWN),
    ...(lines.length > SHOWN && { more: lines.length - SHOWN }),
  }
}

// The tool itself. Missing says which of some symbols are not on the map, as far as there is one.
/** @param {any} tools @param {any} given */
export async function rate({ change, read, view, me, missing }, given) {
  const { id, ...fields } = given
  if (Object.keys(fields).length) {
    const places = (given.checks ?? []).flatMap((check) => check?.at ?? [])
    const lost = places.length ? await missing(places) : []
    if (lost.length)
      throw new Refusal('proof', `The map has no "${lost[0]}". Name a symbol of the map in at, or say it in note.`)
    return change((data, project) => save(data, project, view, me, given))
  }
  const project = read()
  if (id === undefined) return summary(project)
  const rating = project.get('ratings', id)
  if (!rating) throw Error(`ratings has no "${id}".`)
  me.see(project, 'ratings', id)
  return { ...lesson(project, rating, 0), text: rating.text, checks: rating.checks }
}
