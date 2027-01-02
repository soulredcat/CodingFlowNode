import { about } from '../project/rules.mjs'
import { nameOf } from '../project/schema.mjs'
import { BEST, openChecks } from './doubts.mjs'
import { rateOf } from './score.mjs'
import { agedBy, changedBy, overall, standingOf } from './standing.mjs'

const GAPS = 5
const gap = ({ text, about, own, best }) => ({
  criterion: text,
  about,
  own,
  see: best.filter(({ does, link }) => does !== 'no' && link).map(({ link }) => link),
})

// A comparison as an agent needs it: how far the best are ahead, and where to read how they do it.
/** @param {any} p @param {any} rating */
export function lesson(p, rating, most = GAPS) {
  const { doubts, score, best, behind, ahead, ideas } = rateOf(p, rating)
  const state = standingOf(p, rating)
  const aged = agedBy(p, rating)
  return {
    id: rating.id,
    title: nameOf(rating),
    technology: rating.technology,
    state,
    ...(state === 'planned'
      ? { waits_for_answers: openChecks(rating).length }
      : doubts.length
        ? { does_not_count: doubts }
        : { score }),
    ...(rating.commit && { commit: rating.commit }),
    best: best.map(({ reference, technology, score }) => ({
      title: nameOf(reference),
      link: reference.link,
      version: reference.version,
      technology,
      score,
    })),
    they_do_better: behind.slice(0, most).map(gap),
    ...(behind.length > most && { more: behind.length - most }),
    ...(ideas.length > 0 && { ideas: ideas.slice(0, most).map(gap) }),
    ...(ahead.length > 0 && { ahead: ahead.map(({ text }) => text) }),
    ...(state === 'outdated' && { out_of_date: aged.join(' ') }),
  }
}

// What the comparisons say about the symbols of a task.
/** @param {any} p @param {any} task */
export const lessonsFor = (p, task) =>
  about(p.list('ratings'), task)
    .filter((rating) => rating.rated_at)
    .map((rating) => lesson(p, rating))

// Finished work on a rated part has to be compared again, by the one who knows it best.
/** @param {any} p @param {any} task */
export function askFor(p, task) {
  const ratings = about(p.list('ratings'), task).filter((rating) => changedBy(p, rating).includes(task))
  if (!ratings.length) return ''
  const names = ratings.map((rating) => `${rating.id} "${nameOf(rating)}"`).join(', ')
  return `This changed ${names}, so it no longer counts. Once the work is in a commit, answer its criteria again with rate. They stay the same, and so do the ${BEST} repositories.`
}

// All rates in short, the weakest first. A large project can have hundreds of parts.
/** @param {any} project */
export function inShort(project) {
  const lines = project.list('ratings').map((rating) => {
    const { id, title, technology, state, score, does_not_count, out_of_date } = lesson(project, rating, 0)
    return { id, title, technology, state, score, does_not_count: does_not_count?.[0], out_of_date }
  })
  return lines.sort((a, b) => (a.score?.rate ?? 0) - (b.score?.rate ?? 0))
}

const SHOWN = 100
/** @param {any} project */
export function summary(project) {
  const lines = inShort(project)
  const { score, counts } = overall(project)
  return {
    // Only active ones are part of it.
    overall: score,
    counts,
    repositories: project.list('references').length,
    ratings: lines.slice(0, SHOWN),
    ...(lines.length > SHOWN && { more: lines.length - SHOWN }),
  }
}
