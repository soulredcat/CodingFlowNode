import { OWNER, nameOf } from '../project/schema.mjs'
import { Refusal } from '../project/refusal.mjs'
import { put } from '../project/store.mjs'
import { referencesOf } from './doubts.mjs'
import { levels } from './format.mjs'
import { withRound } from './history.mjs'
import { progressOf } from './progress.mjs'
import { rateOf } from './score.mjs'
import { isAuthor, overall, reviewOf, standingOf, worksOn } from './standing.mjs'

// Why somebody cannot review this rating.
function barred(project, rating, me) {
  if (isAuthor(project, rating, me)) return 'You made this comparison yourself.'
  if (worksOn(project, rating, me)) return 'You worked on this part of the project yourself.'
  return ''
}
const needs = (state) => state === 'unreviewed' || state === 'disputed'
const called = (references, who) =>
  who === 'own' ? 'this project' : nameOf(references.find(({ id }) => id === who) ?? { id: who })

// What a reviewer gets: the questions and where to look, without the answers. Otherwise it would only nod.
function sheet(project, rating) {
  const references = referencesOf(project, rating)
  const { open, undecided } = reviewOf(project, rating)
  const waiting = Map.groupBy(open, ({ check }) => check)
  return {
    id: rating.id,
    title: nameOf(rating),
    nodes: rating.nodes,
    files: rating.files,
    commit: rating.commit,
    repositories: references.map(({ id, title, link, version, stars }) => ({
      title,
      link,
      version,
      stars,
      why: rating.chosen?.find(({ reference }) => reference === id)?.why,
      built_with: rating.uses?.find(({ reference }) => reference === id),
    })),
    search: rating.search,
    considered: rating.considered,
    ...(rating.changes && { changed_after_the_answers: rating.changes }),
    decide: undecided,
    criteria: [...waiting].map(([{ text, about, why, at, best }, points]) => ({
      text,
      about,
      why,
      ...(points.some(({ who }) => who === 'own') && { own: at ?? 'look for it in the files of this part' }),
      ...(points.some(({ who }) => who !== 'own') && {
        best: references.map(({ id }) =>
          points.some(({ who }) => who === id) ? best.find(({ reference }) => reference === id)?.link : null
        ),
      }),
    })),
    next: 'Open each source and answer for yourself: does the code there do this? Look further when the source does not show it. Pass id, criteria and repositories (fair: yes or no, with a note), and answers with own and best in the same order. Leave out own or put null into best where nothing is asked. Do not read what the comparison says before.',
  }
}

// What the reviewer saw and the comparison did not say.
export function differences(project, rating) {
  const references = referencesOf(project, rating)
  const { disputes, unfair } = reviewOf(project, rating)
  return [
    ...unfair.map(({ key, note, by }) => ({ about: key, review: 'not fair', by, note })),
    ...disputes.map(({ check, who, does, second }) => {
      const link = check.best.find(({ reference }) => reference === who)?.link
      return {
        criterion: check.text,
        about: called(references, who),
        comparison: does,
        source: who === 'own' ? (check.at ?? check.note) : link,
        review: second.does,
        by: second.by,
        note: second.note,
      }
    }),
  ]
}

const isVerdict = (value) => value === undefined || ['yes', 'no'].includes(value?.fair)
function fill(data, project, { view, me }, { id, criteria, repositories, answers = [] }) {
  const rating = project.get('ratings', id)
  const why = barred(project, rating, me.id)
  if (why) throw new Refusal('proof', `${why} Somebody else has to review it.`)
  const state = standingOf(project, rating)
  if (['planned', 'invalid', 'outdated'].includes(state))
    throw new Refusal(
      'early',
      `There is nothing to review yet, because ${id} is ${state}. Somebody compares it first.`
    )
  for (const verdict of [criteria, repositories]) {
    if (!isVerdict(verdict)) throw Error('criteria and repositories have to be {"fair": "yes" or "no", "note"}.')
    if (verdict?.fair === 'no' && !verdict.note) throw Error('Say in note what is not fair.')
  }
  const review = structuredClone(rating.review ?? { answers: [] })
  for (const [key, verdict] of Object.entries({ criteria, repositories }))
    if (verdict) review[key] = { fair: verdict.fair, by: me.id, ...(verdict.note && { note: verdict.note }) }
  for (const { text, own, best = [], note } of answers) {
    const check = rating.checks.find((check) => check.text === text)
    if (!check) throw Error(`"${text}" is none of the criteria of ${id}.`)
    if (
      !Array.isArray(best) ||
      best.length > check.best.length ||
      ![own, ...best].every((does) => does == null || levels.includes(does))
    )
      throw Error(
        `"${text}": own is ${levels.join(', ')}, and best a list of them in the order of the repositories.`
      )
    let found = review.answers.find((answer) => answer.text === text)
    if (!found) review.answers.push((found = { text, best: [] }))
    const said = (does) => ({ does, by: me.id, ...(note && { note }) })
    if (own) found.own = { ...said(own), commit: rating.commit }
    for (const [place, does] of best.entries()) {
      if (!does) continue
      const { reference } = check.best[place]
      found.best = [...found.best.filter((entry) => entry.reference !== reference), { reference, ...said(does) }]
    }
  }
  // Criteria that were dropped need nobody who looked at them.
  review.answers = review.answers.filter(({ text }) => rating.checks.some((check) => check.text === text))
  put(data, 'ratings', id, { review })
  return settled(data, view, id)
}

// Note who confirmed the latest result, once nobody disagrees any more. The author can be the one who gives in.
/** @param {any} data @param {any} view @param {string} id */
export function confirm(data, view, id) {
  const project = view(data)
  const rating = project.get('ratings', id)
  if (standingOf(project, rating) !== 'active' || !rating.history?.length) return
  const last = { ...rating.history.at(-1), reviewed_by: reviewOf(project, rating).reviewers }
  put(data, 'ratings', id, { history: [...rating.history.slice(0, -1), last] })
}

// What is left to do after a review.
function settled(data, view, id) {
  confirm(data, view, id)
  const project = view(data)
  const rating = project.get('ratings', id)
  const state = standingOf(project, rating)
  const { open, undecided, agreed } = reviewOf(project, rating)
  const differ = differences(project, rating)
  return {
    reviewed: id,
    state,
    agreed,
    open: open.length + undecided.length,
    ...(differ.length > 0 && { differ }),
    ...(state === 'active' && {
      score: rateOf(project, rating).score,
      // What the commit did to this part, next to the last result that somebody checked.
      change: progressOf(project, rating).find(({ round }) => round)?.change,
      overall: overall(project).score,
    }),
    next: differ.length
      ? 'Look at these again. When you still disagree, its author corrects the answer with rate or names a better source, and the owner can decide with cfn-mcp --review.'
      : state === 'active'
        ? 'It counts now.'
        : 'Go on with the rest. Without answers this tool lists what is still open.',
  }
}

// Somebody else answers the same questions. Without answers it hands them out.
/** @param {any} tools @param {any} given */
export function rateReview(tools, { id, ...given }) {
  const { change, read, repo } = tools
  const project = read()
  const me = tools.me.who(project.list('agents'))
  if (Object.values(given).some((value) => value !== undefined)) {
    const rating = project.get('ratings', id)
    if (!rating) throw Error(`ratings has no "${id}".`)
    if (rating.commit && repo.movedTo(rating.commit, rating.files))
      throw new Refusal(
        'early',
        `The code of this part changed since ${rating.commit.slice(0, 7)}. Somebody has to compare it again first.`
      )
    return change((data, latest) => fill(data, latest, tools, { id, ...given }))
  }
  const waiting = project.list('ratings').filter((rating) => needs(standingOf(project, rating)))
  const mine = waiting.filter((rating) => !barred(project, rating, me))
  const rating =
    id === undefined
      ? (mine.find((rating) => reviewOf(project, rating).open.length) ?? mine[0])
      : project.get('ratings', id)
  if (id !== undefined && !rating) throw Error(`ratings has no "${id}".`)
  if (!rating)
    return {
      waiting: waiting.length,
      next: waiting.length
        ? 'You made these comparisons or worked on these parts yourself. Somebody else has to review them.'
        : 'No rating waits for a review.',
    }
  const why = barred(project, rating, me)
  if (why) throw new Refusal('proof', `${why} Somebody else has to review it.`)
  const state = standingOf(project, rating)
  if (!needs(state))
    return {
      id: rating.id,
      state,
      next: state === 'active' ? 'Somebody reviewed it already.' : 'It has to be compared first.',
    }
  const differ = differences(project, rating)
  return { waiting: mine.length, ...sheet(project, rating), ...(differ.length > 0 && { differ }) }
}

// Disputes that only the owner can end: each answer about which the comparison and its review still differ.
/** @param {any} project */
export const disputesOf = (project) =>
  project.list('ratings').flatMap((rating) => {
    if (standingOf(project, rating) !== 'disputed') return []
    const references = referencesOf(project, rating)
    const { disputes, unfair } = reviewOf(project, rating)
    return [
      ...disputes.map((dispute) => ({ rating, ...dispute, name: called(references, dispute.who) })),
      // What the owner said stays, until the criteria or the repositories change.
      ...unfair.filter(({ by }) => by !== OWNER).map((verdict) => ({ rating, verdict })),
    ]
  })

// The owner finds the comparison right (keep) or its review. Their reason stays with the answer.
/** @param {any} data @param {any} view @param {any} dispute @param {boolean} keep @param {string} [why] */
export function decide(data, view, { rating: { id }, check, who, verdict }, keep, why) {
  const rating = view(data).get('ratings', id)
  const review = structuredClone(rating.review)
  const checks = structuredClone(rating.checks)
  if (verdict) {
    const said = { ...review[verdict.key], by: OWNER, fair: keep ? 'yes' : 'no' }
    review[verdict.key] = why ? { ...said, note: why } : said
  } else {
    const at = (entry) => (who === 'own' ? entry : entry.best.find(({ reference }) => reference === who))
    const key = who === 'own' ? 'own' : 'does'
    const answer = at(checks.find(({ text }) => text === check.text))
    const second = at(review.answers.find(({ text }) => text === check.text))
    const said = who === 'own' ? second.own : second
    if (keep) Object.assign(said, { does: answer[key], by: OWNER })
    else answer[key] = said.does
    if (why) said.note = why
  }
  put(data, 'ratings', id, { review, checks })
  const after = view(data)
  const next = after.get('ratings', id)
  if (rateOf(after, next).score) put(data, 'ratings', id, { history: withRound(after, next) })
  return settled(data, view, id)
}
