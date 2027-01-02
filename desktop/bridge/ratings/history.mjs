import { nameOf } from '../project/schema.mjs'
import { print } from '../project/seal.mjs'
import { measures } from './format.mjs'
import { rateOf } from './score.mjs'
/** @typedef {import('./format.mjs').Round} Round */

// What the rates were made from: the criteria, the repositories, and what these do. Two rates can only be compared when
// all of it stayed the same. Then only this project can have changed.
/** @param {any} rating */
export const measureOf = ({ checks = [], references = [] }) =>
  print(
    JSON.stringify([
      checks.map(({ text, about, best }) => [
        text,
        about,
        references.map((id) => best.find(({ reference }) => reference === id)?.does),
      ]),
      references,
    ])
  )

/** @param {any} project @param {any} rating @returns {any} */
function roundOf(project, rating) {
  const { score, best } = rateOf(project, rating)
  return {
    commit: rating.commit,
    at: rating.rated_at,
    by: rating.by,
    measure: measureOf(rating),
    own: (rating.checks ?? []).map(({ own }) => own),
    ...score,
    best: best.map(({ reference, score }) => ({ title: nameOf(reference), rate: score?.rate })),
  }
}

// Every result stays with its commit, so that nobody has to believe that a rate went up.
/** @param {any} project @param {any} rating @returns {Round[]} */
export function withRound(project, rating) {
  const rounds = rating.history ?? []
  const [last, round] = [rounds.at(-1), roundOf(project, rating)]
  const same =
    ['commit', 'measure', 'rate', ...measures].every((key) => last?.[key] === round[key]) &&
    JSON.stringify([last?.best, last?.own]) === JSON.stringify([round.best, round.own])
  return same ? rounds : [...rounds, round]
}
