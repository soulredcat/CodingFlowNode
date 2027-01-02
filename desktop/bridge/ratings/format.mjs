// How comparisons with other repositories are kept in the project file. This is apart from the other sections, because
// the ratings have an engine of their own.
export const levels = ['yes', 'partly', 'no']
// What a rate is made of: can people rely on it today, has it proven itself, and how modern and capable is it.
export const aspects = ['ready', 'mature', 'advanced']
// What nobody else does is no flaw of the others, so it has a rate of its own beside the other three.
export const INNOVATION = 'innovation'
export const measures = [...aspects, INNOVATION]

// A rating goes through these steps:
//   1. The criteria and the three repositories are fixed (fixed_at), with a reason for each of them.
//   2. Somebody answers them for a commit of this project (commit, rated_at). From then on, changes need a reason.
//   3. Somebody else answers them again without seeing these answers (review).
// Every result stays in history.
export const sections = {
  ratings: {
    one: 'rating',
    about:
      'How well a part of the project is built, next to the three best repositories that do the same job. The tool rate writes them and works out the rate, and rate_review lets somebody else check it.',
    fields: {
      title: 'line',
      technology: 'line',
      text: 'text',
      references: '@references*',
      // Why each of them is one of the best for this part.
      chosen: 'reasons',
      search: 'text',
      considered: 'others',
      fixed_at: 'time',
      // When somebody first sent answers, also when they were refused.
      tried_at: 'time',
      uses: 'uses',
      checks: 'checks',
      // The commit of this project that the answers are about, and the files of the part in it.
      commit: 'line',
      files: 'words',
      rated_at: 'time',
      authors: '@agents*',
      // A later commit that changed these files.
      moved_to: 'line',
      changes: 'changes',
      review: 'review',
      history: 'rounds',
      tasks: '@tasks*',
      nodes: 'nodes',
    },
  },
  references: {
    one: 'reference',
    about:
      'The similar repositories that ratings compare with, each at a fixed version. The tool rate writes them.',
    fields: { title: 'line', text: 'text', link: 'line', version: 'line', stars: 'number' },
  },
  commits: {
    one: 'commit',
    about:
      'The latest commits of this project, and which rated parts they changed. The tools read them from Git, so a commit that nobody rated is missing nowhere.',
    fields: { title: 'line', committed_at: 'time', parts: 'words' },
  },
}

// Only the tools for ratings write these.
export const kept = Object.keys(sections)

/** @param {unknown} value @param {number} most */
const isText = (value, most) => typeof value === 'string' && value.trim().length > 0 && value.length <= most
/** @param {unknown} value @param {number} most */
const maybe = (value, most) => value === undefined || isText(value, most)
/** @param {unknown} value @param {(item: any) => boolean} test */
const isList = (value, test) =>
  Array.isArray(value) && value.length <= 10000 && value.every((item) => test(item ?? {}))
const isTime = (/** @type {any} */ value) => isText(value, 40) && !isNaN(Date.parse(value))
const isRate = (/** @type {any} */ value) => typeof value === 'number' && value >= 1 && value <= 10
const [NAME, LINE, NOTE] = [2048, 300, 1000]

const tests = {
  uses: (/** @type {any} */ value) =>
    isList(
      value,
      ({ reference, technology, link }) => isText(reference, NAME) && isText(technology, LINE) && maybe(link, NOTE)
    ),
  reasons: (/** @type {any} */ value) =>
    isList(value, ({ reference, why }) => isText(reference, NAME) && isText(why, NOTE)),
  // A criterion without answers waits for somebody who looks.
  checks: (/** @type {any} */ value) =>
    isList(
      value,
      ({ text, about, why, own, at, note, best }) =>
        isText(text, LINE) &&
        measures.includes(about) &&
        maybe(why, NOTE) &&
        (own === undefined || levels.includes(own)) &&
        maybe(at, NAME) &&
        maybe(note, NOTE) &&
        isList(
          best,
          ({ reference, does, link }) => isText(reference, NAME) && levels.includes(does) && maybe(link, NOTE)
        )
    ),
  others: (/** @type {any} */ value) =>
    isList(
      value,
      ({ title, link, why, stars }) =>
        isText(title, LINE) &&
        isText(link, NOTE) &&
        isText(why, NOTE) &&
        (stars === undefined || Number.isSafeInteger(stars))
    ),
  changes: (/** @type {any} */ value) =>
    isList(
      value,
      ({ at, by, why, text }) => isTime(at) && maybe(by, NAME) && isText(why, NOTE) && isText(text, 16000)
    ),
  review: (/** @type {any} */ value) =>
    !!value &&
    typeof value === 'object' &&
    ['criteria', 'repositories'].every(
      (key) =>
        value[key] === undefined ||
        (['yes', 'no'].includes(value[key].fair) && isText(value[key].by, NAME) && maybe(value[key].note, NOTE))
    ) &&
    isList(
      value.answers,
      ({ text, own, best }) =>
        isText(text, LINE) &&
        (own === undefined || isSecond(own)) &&
        isList(best, (answer) => isText(answer.reference, NAME) && isSecond(answer))
    ),
  rounds: (/** @type {any} */ value) =>
    isList(
      value,
      ({ commit, at, by, measure, own, best, reviewed_by, ...rates }) =>
        isText(commit, LINE) &&
        isTime(at) &&
        maybe(by, NAME) &&
        isText(measure, LINE) &&
        (own === undefined || isList(own, (level) => levels.includes(level))) &&
        isList(best, ({ title, rate }) => isText(title, LINE) && isRate(rate)) &&
        (reviewed_by === undefined || isList(reviewed_by, (name) => isText(name, NAME))) &&
        ['rate', ...measures].every((key) => isRate(rates[key]))
    ),
}
const isSecond = (/** @type {any} */ { does, by, note, commit }) =>
  levels.includes(does) && isText(by, NAME) && maybe(note, NOTE) && maybe(commit, LINE)

const words = {
  uses: 'must be a list of {"technology", "link"}',
  checks: `must be a list of {"text", "about": ${measures.join('|')}, "why", "own": ${levels.join('|')}, "at", "note", "best": [{"does": ${levels.join('|')}, "link"}]}`,
  reasons: 'must be a list of {"reference", "why"}',
  others: 'must be a list of {"title", "link", "why", "stars"}',
  changes: 'must be a list of {"at", "by", "why", "text"}',
  review: 'must hold the answers of somebody else',
  rounds: 'must be a list of earlier results',
}

// What is wrong with a value of one of the kinds above. Undefined means that it is another kind.
/** @param {string} kind @param {unknown} value @returns {string | undefined} */
export function fault(kind, value) {
  if (!Object.hasOwn(tests, kind)) return undefined
  const known = /** @type {keyof typeof tests} */ (kind)
  return tests[known](value) ? '' : words[known]
}

/**
 * @typedef {'yes' | 'partly' | 'no'} Level
 * @typedef {'ready' | 'mature' | 'advanced' | 'innovation'} Measure
 * @typedef {{
 *   text: string, about: Measure, why?: string, own?: Level, at?: string, note?: string,
 *   best: { reference: string, does: Level, link?: string }[]
 * }} Check
 * @typedef {{ does: Level, by: string, note?: string, commit?: string }} Second
 * @typedef {{ fair: 'yes' | 'no', by: string, note?: string }} Verdict
 * @typedef {{
 *   criteria?: Verdict, repositories?: Verdict,
 *   answers: { text: string, own?: Second, best: (Second & { reference: string })[] }[]
 * }} Review
 * @typedef {{
 *   commit: string, at: string, by?: string, measure: string, own?: Level[], rate: number, ready: number, mature: number,
 *   advanced: number, innovation: number, best: { title: string, rate: number }[], reviewed_by?: string[]
 * }} Round
 * @typedef {{
 *   technology?: string, references?: string[], search?: string, fixed_at?: string, tried_at?: string,
 *   chosen?: { reference: string, why: string }[],
 *   considered?: { title: string, link: string, why: string, stars?: number }[],
 *   uses?: { reference: string, technology: string, link?: string }[], checks?: Check[], commit?: string,
 *   files?: string[], rated_at?: string, authors?: string[], moved_to?: string, review?: Review, history?: Round[],
 *   changes?: { at: string, by?: string, why: string, text: string }[], link?: string, version?: string,
 *   stars?: number, committed_at?: string, parts?: string[]
 * }} Fields
 */
