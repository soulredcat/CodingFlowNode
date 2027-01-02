import { nameOf } from '../project/schema.mjs'
import { Refusal } from '../project/refusal.mjs'
import { find, put, remove, verify } from '../project/store.mjs'
import { answerDoubts, openChecks, planDoubts, referencesOf } from './doubts.mjs'
import { aspects } from './format.mjs'
import { withRound } from './history.mjs'
import { progressOf } from './progress.mjs'
import { track } from './track.mjs'
import { lesson, summary } from './lessons.mjs'
import { confirm, differences } from './reviewer.mjs'
import { rateOf } from './score.mjs'
import { reviewOf } from './standing.mjs'

// A repository at one version. The same one serves every rating that names it, and each of them has its own reason.
function referTo(data, given, me) {
  if (!given || typeof given !== 'object') throw Error('Every reference needs a title, link, version and why.')
  const { id, why, ...fields } = given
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

// Repositories that no rating names any more.
export function prune(data) {
  const used = new Set(data.ratings?.flatMap(({ references }) => references ?? []))
  for (const { id } of [...(data.references ?? [])]) if (!used.has(id)) remove(data, 'references', id)
}

const refuse = (what, doubts) => {
  const more = doubts.length > 8 ? ` There are ${doubts.length - 8} more faults.` : ''
  throw new Refusal('proof', `${what} ${doubts.slice(0, 8).join(' ')}${more}`)
}
const known = (project, id) => {
  const rating = project.get('ratings', id)
  if (!rating) throw Error(`ratings has no "${id}". Leave id out to add one.`)
  return rating
}
const quoted = (texts) => texts.map((text) => `"${text}"`).join(', ')

// The criteria without their answers. One with the same words and the same measure keeps what was answered.
function criteriaFrom(given, old = [], names) {
  if (!Array.isArray(given)) throw Error('criteria has to be a list of {"text", "about", "why"}.')
  const texts = given.map((item) => item?.text)
  const twice = texts.find((text, place) => texts.indexOf(text) !== place)
  if (twice) throw Error(`The criterion "${twice}" appears twice.`)
  return given.map(({ text, about, why, ...rest }) => {
    if (Object.keys(rest).length)
      throw Error(`A criterion holds only text, about and why, not ${Object.keys(rest).join(', ')}.`)
    const last = old.find((check) => check.text === text && check.about === about)
    return { ...(last ?? { best: [] }), text, about, why: why ?? last?.why }
  })
}

// What a later change did to the criteria and the repositories, for everybody who wants to know whether it was fair.
function differenceBetween(before, last, after, next) {
  const names = (project, rating) => referencesOf(project, rating).map((entry) => nameOf(entry))
  const [old, now] = [last, next].map(({ checks = [] }) => checks.map(({ text, about }) => `${text} (${about})`))
  const [were, are] = [names(before, last), names(after, next)]
  const without = (list, other) => list.filter((item) => !other.includes(item))
  return {
    criteria: [
      ...without(old, now).map((text) => `Criterion removed: ${text}.`),
      ...without(now, old).map((text) => `Criterion added: ${text}.`),
    ],
    repositories: were.join() === are.join() ? [] : [`Repositories: ${were.join(', ')} → ${are.join(', ')}.`],
  }
}

// Step 1: fix what will be compared and with whom, before anybody looks for answers.
function plan(data, project, { view, me }, given, part) {
  const { id, references, criteria, considered, search, files: _, why, ...fields } = given
  const last = id === undefined ? undefined : known(project, id)
  const twin = project.list('ratings').find((other) => !last && nameOf(other) === fields.title)
  if (twin) throw new Refusal('duplicate', `${twin.id} rates "${fields.title}" already. Pass its id to update it.`)
  me.unchanged(project, 'ratings', id)
  const names = references?.map((reference) => referTo(data, reference, me.id)) ?? last?.references ?? []
  const checks = criteria ? criteriaFrom(criteria, last?.checks) : (last?.checks ?? [])
  // Answers about another part say nothing about this one.
  const another = !!last?.files && !!part && part.join('\0') !== last.files.join('\0')
  const reasons = names.flatMap((reference, place) => {
    const why = references?.[place]?.why ?? last?.chosen?.find((entry) => entry.reference === reference)?.why
    return why ? [{ reference, why }] : []
  })
  const now = new Date().toISOString()
  const entry = put(
    data,
    'ratings',
    id,
    {
      ...fields,
      references: names,
      considered,
      search,
      chosen: reasons,
      files: part,
      checks: checks.map(({ own, at, note, best, ...check }) => ({
        ...check,
        ...(!another && JSON.parse(JSON.stringify({ own, at, note }))),
        best: best.filter(({ reference }) => names.includes(reference)),
      })),
      uses: last?.uses?.filter(({ reference }) => names.includes(reference)),
      fixed_at: now,
      authors: [...new Set([...(last?.authors ?? []), me.id])],
    },
    me.id
  )
  verify(data, 'ratings', entry)
  prune(data)
  const after = view(data)
  const next = after.get('ratings', entry.id)
  const doubts = planDoubts(after, next)
  if (doubts.length) refuse('The criteria and the repositories are not fixed yet.', doubts)
  const left = openChecks(next)
  if (last?.rated_at && !left.length && answerDoubts(after, next).length)
    refuse('With this change the comparison would not count any more.', answerDoubts(after, next))
  if (last?.tried_at) {
    // Somebody knows the answers by now, so a change could be made to fit them.
    const { criteria, repositories } = differenceBetween(project, last, after, next)
    const text = [...criteria, ...repositories].join(' ')
    if (text && !why)
      throw new Refusal(
        'proof',
        `The criteria and the repositories were fixed on ${last.fixed_at}, and somebody answered them since. Say in why they have to change. Everybody will see it, and somebody else has to agree. ${text}`
      )
    if (text) {
      const review = { ...next.review, answers: next.review?.answers ?? [] }
      if (criteria.length) delete review.criteria
      if (repositories.length) delete review.repositories
      put(data, 'ratings', entry.id, {
        changes: [...(last.changes ?? []), { at: now, by: me.id, why, text }],
        review,
        ...(next.rated_at && !left.length && { history: withRound(after, next) }),
      })
    }
  }
  return {
    planned: entry.id,
    fixed_at: now,
    waits_for_answers: left.map(({ text }) => text),
    next: left.length
      ? `Now read the code of this project and of the ${names.length} repositories at these versions, and answer with rate: id, technology, uses and answers.`
      : 'Every criterion has its answers. Somebody else has to review the change with rate_review.',
  }
}

// Step 2: answer the criteria for a commit. Answers that do not count are refused, with everything that is wrong.
function answer(data, project, { view, me }, { id, answers = [], uses, ...fields }, now) {
  const last = known(project, id)
  if (!last.fixed_at || planDoubts(project, last).length)
    refuse('Fix its criteria and repositories first.', planDoubts(project, last))
  me.unchanged(project, 'ratings', id)
  const names = last.references ?? []
  const { place, moved, seen } = now
  if (!place || last.commit !== now.commit || last.files?.join('\0') !== now.files?.join('\0'))
    throw new Refusal('overwrite', 'Somebody else changed this rating a moment ago. Send your answers again.')
  const given = new Map(answers.map((item) => [item?.text, item]))
  for (const [text, { about, why, ...rest }] of given) {
    if (!last.checks.some((check) => check.text === text))
      throw Error(
        `"${text}" is none of the criteria that were fixed on ${last.fixed_at}. To change them, pass all criteria again and say in why.`
      )
    if (about || why) throw Error(`"${text}": about and why belong to the criteria, which are fixed.`)
    given.set(text, rest)
  }
  // Answers about code that changed are worth nothing, so each one has to be given again.
  const stale = last.commit && moved ? last.checks.filter(({ text }) => !given.get(text)?.own) : []
  if (stale.length)
    throw new Refusal(
      'proof',
      `The code of this part changed since ${last.commit.slice(0, 7)}. Answer own again for ${quoted(stale.map(({ text }) => text))}.`
    )
  const checks = last.checks.map((check) => {
    const { best, ...own } = given.get(check.text) ?? {}
    return {
      ...check,
      // A new answer brings its own source.
      ...(own.own && { at: undefined, note: undefined }),
      ...own,
      best: best ? inOrder(`"${check.text}": best`, best, names) : check.best,
    }
  })
  const entry = put(
    data,
    'ratings',
    id,
    {
      ...fields,
      uses: uses ? inOrder('uses', uses, names) : last.uses,
      checks: checks.map((check) => JSON.parse(JSON.stringify(check))),
      commit: moved ? place.commit : last.commit,
      files: place.files,
      rated_at: new Date().toISOString(),
      tried_at: last.tried_at ?? new Date().toISOString(),
      moved_to: null,
      authors: [...new Set([...(last.authors ?? []), me.id])],
    },
    me.id
  )
  verify(data, 'ratings', entry)
  const after = view(data)
  const next = after.get('ratings', id)
  const doubts = answerDoubts(after, next)
  if (doubts.length) refuse('This comparison does not count yet.', doubts)
  put(data, 'ratings', id, { history: withRound(after, next) })
  confirm(data, view, id)
  track(data, view(data), seen)
  return report(view(data), id)
}

// One that does everything may be that good, or somebody did not look closely. For this project one aspect is enough.
function report(project, id) {
  const rating = project.get('ratings', id)
  const { score: own, best } = rateOf(project, rating)
  const full = aspects.filter((aspect) => own?.[aspect] === 10)
  const flawless = [
    ...(full.length
      ? ['this project' + (full.length < aspects.length ? ` about ${full.join(' and ')}` : '')]
      : []),
    ...best.filter(({ score }) => score?.rate === 10).map(({ reference }) => `"${nameOf(reference)}"`),
  ]
  const rated = lesson(project, rating, Infinity)
  return {
    rated,
    overall: summary(project).overall,
    ...(flawless.length > 0 && {
      look_again: `Nothing is missing in ${flawless.join(' and ')}. Look once more at the sources of these answers, and correct them when you find something.`,
    }),
    ...(rated.state !== 'active' && {
      next: 'It counts once somebody else has checked it: another agent, who did not work on it, calls rate_review. A second session that the owner opens beside this one can do it as well. Go on with other work, and do not review it yourself.',
    }),
  }
}

// The files of a part: as somebody named them, as they were, or as its symbols tell.
function partOf(repo, last, { nodes, files }) {
  const named = (nodes ?? last?.nodes ?? []).map((node) => node.split('::')[0])
  const own = files ?? (nodes ? undefined : last?.files) ?? named
  return own.length ? repo.find(own).files : undefined
}

// What Git says about a part. It is asked before the project file is locked for the others.
function nowOf(repo, project, rating) {
  if (!rating?.files || planDoubts(project, rating).length) return {}
  const { commit, files } = rating
  const place = repo.at(files)
  const since = commit && repo.since(commit)
  return { commit, files, place, moved: !since || !!repo.movedTo(commit, files, since), seen: repo.look(project) }
}

const SHOWN = 20
// Its results, and what each commit did to them. A commit that nobody rated has none.
function historyOf(project, rating) {
  const rows = progressOf(project, rating).map(({ commit, title, at, round, corrected, change }) => {
    const { measure, own, ...rates } = round ?? { rate: null }
    return { commit, title, committed_at: at, ...rates, ...(corrected && { corrected }), change }
  })
  return { history: rows.slice(0, SHOWN), ...(rows.length > SHOWN && { older: rows.length - SHOWN }) }
}

const planning = ['criteria', 'references', 'considered', 'search', 'nodes', 'files', 'why']
const answering = ['answers', 'uses', 'technology']
// The tool itself. Missing says which of some symbols are not on the map, as far as there is one.
/** @param {any} tools @param {any} given */
export async function rate(tools, given) {
  const { change, read, me, missing } = tools
  const { id, ...fields } = given
  const has = (names) => names.some((name) => fields[name] !== undefined)
  if (has(planning) && has(answering))
    throw Error(
      'First fix the criteria and the repositories, before you look for answers. Then pass answers, uses and technology in a call of their own.'
    )
  if (Object.keys(fields).length) {
    const places = [...(fields.answers ?? []).flatMap((item) => item?.at ?? []), ...(fields.nodes ?? [])]
    const lost = places.length ? await missing(places) : []
    if (lost.length)
      throw new Refusal('proof', `The map has no "${lost[0]}". Name a symbol or a folder of the map.`)
    if (id === undefined && has(answering))
      throw Error('Fix the criteria and the repositories first, and pass the id that you get with your answers.')
    if (id === undefined || has(planning)) {
      const part = partOf(tools.repo, read().get('ratings', id), fields)
      return change((data, project) => plan(data, project, tools, given, part))
    }
    if (has(answering)) {
      try {
        const project = read()
        const now = nowOf(tools.repo, project, project.get('ratings', id))
        return change((data, latest) => answer(data, latest, tools, given, now))
      } catch (error) {
        // Who sent answers knows them, whether they counted or not. So later changes of the criteria need a reason.
        if (
          error instanceof Refusal &&
          error.kind === 'proof' &&
          read().get('ratings', id)?.tried_at === undefined
        )
          change((data) => put(data, 'ratings', id, { tried_at: new Date().toISOString() }))
        throw error
      }
    }
    // A name, a summary or a task changes nothing about the comparison.
    return change((data, project) => {
      known(project, id)
      me.unchanged(project, 'ratings', id)
      verify(data, 'ratings', put(data, 'ratings', id, fields))
      return { rated: lesson(tools.view(data), tools.view(data).get('ratings', id)) }
    })
  }
  const project = read()
  if (id === undefined) return summary(project)
  const rating = known(project, id)
  me.see(project, 'ratings', id)
  const { text, search, considered, changes, checks } = rating
  const { open, reviewers } = reviewOf(project, rating)
  const review = { by: reviewers, open: open.length, differ: differences(project, rating) }
  const whole = { text, search, considered, changes, criteria: checks, review }
  return { ...lesson(project, rating, 0), ...whole, ...historyOf(project, rating) }
}
