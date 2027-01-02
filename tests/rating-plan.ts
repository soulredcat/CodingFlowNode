// Ratings as they stand in a project file, for the tests of the app.
import { rows } from './rating.mjs'

type Does = 'yes' | 'partly' | 'no'
export const references = ['alpha', 'beta', 'gamma'].map((title) => ({
  id: title,
  title,
  link: `https://git.example/${title}/shop`,
  version: 'v1',
  stars: 12500,
}))
const file = (place: number, name = 'cart.ts') => references[place].link + '/blob/v1/' + name
const checks = (rows as { about: string; text: string; own: Does; does: Does[] }[]).map((row) => ({
  text: row.text,
  about: row.about,
  why: 'People pay with it.',
  own: row.own,
  note: 'In the cart',
  ...(row.text === 'Counts in cents' && { at: 'shop/cart.ts' }),
  best: row.does.map((does, place) => ({ reference: references[place].id, does, link: file(place) })),
}))
export const first = 'a'.repeat(40)
export const second = 'b'.repeat(40)
const oldest = '0'.repeat(40)
const unrated = 'd'.repeat(40)
// Commits as the tools read them from Git. Nobody rated two of them.
export const commits = [
  { id: oldest, title: 'Begin', day: '04-28', parts: ['rating1'] },
  { id: first, title: 'Count in cents', day: '04-30', parts: ['rating1'] },
  { id: unrated, title: 'Round up', day: '05-15', parts: ['rating1'] },
  { id: second, title: 'Keep orders', day: '05-31', parts: ['rating1', 'rating2'] },
  { id: 'e'.repeat(40), title: 'Say hello', day: '06-02', parts: [] },
].map(({ day, ...entry }) => ({ ...entry, committed_at: `2026-${day}T10:00:00Z` }))
const rated = '2026-06-01T10:00:00Z'
const round = {
  commit: first,
  at: '2026-05-01T10:00:00Z',
  by: 'codex',
  measure: 'm1',
  rate: 4.2,
  ready: 4,
  mature: 5,
  advanced: 3.6,
  innovation: 1,
  best: references.map(({ title }) => ({ title, rate: 9 })),
  reviewed_by: ['gemini'],
}
// Somebody else gave the same answers.
export const reviewOf = (list: typeof checks, commit = second, by = 'gemini') => ({
  criteria: { fair: 'yes', by },
  repositories: { fair: 'yes', by },
  answers: list.map(({ text, own, best }) => ({
    text,
    own: { does: own, by, commit },
    best: best.map(({ reference, does }) => ({ reference, does, by })),
  })),
})
export const cart = {
  id: 'rating1',
  title: 'Cart',
  technology: 'TypeScript',
  by: 'codex',
  authors: ['codex'],
  nodes: ['shop/cart.ts'],
  files: ['shop/cart.ts'],
  commit: second,
  fixed_at: '2026-04-30T10:00:00Z',
  tried_at: '2026-05-01T10:00:00Z',
  rated_at: rated,
  updated_at: rated,
  search: 'Searched for carts with many stars.',
  references: references.map(({ id }) => id),
  chosen: references.map(({ id, title }) => ({ reference: id, why: `${title} sells in the same way.` })),
  considered: ['delta', 'epsilon'].map((title) => ({
    title,
    link: 'https://git.example/' + title,
    why: 'Nobody looks after it.',
  })),
  uses: ['Rust', 'Go', 'PHP'].map((technology, place) => ({
    reference: references[place].id,
    technology,
    link: file(place, 'README.md'),
  })),
  checks,
  review: reviewOf(checks),
  history: [
    { ...round, measure: 'm0', rate: 3.1, commit: oldest },
    { ...round, rate: 4.4, reviewed_by: undefined },
    round,
    { ...round, commit: second, at: rated, rate: 5.9, ready: 6.1, mature: 8, innovation: 4 },
  ],
  changes: [
    {
      at: '2026-05-01T09:00:00Z',
      by: 'codex',
      why: 'The law changed.',
      text: 'Criterion added: Opens old orders.',
    },
  ],
}
type Rating = typeof cart
// Another part with other answers, which somebody reviewed as well.
export function part(
  id: string,
  title: string,
  own: (about: string) => Does | undefined,
  more: Partial<Rating> = {}
) {
  const list = checks.map((check) => ({ ...check, own: own(check.about) ?? check.own }))
  return { ...cart, id, title, checks: list, review: reviewOf(list), ...more }
}
