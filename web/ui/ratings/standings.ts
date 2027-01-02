import { nameOf } from '../../../desktop/bridge/project/schema.mjs'
import { openChecks, referencesOf } from '../../../desktop/bridge/ratings/doubts.mjs'
import { rateOf } from '../../../desktop/bridge/ratings/score.mjs'
import { agedBy, reviewOf, standingOf, type Standing } from '../../../desktop/bridge/ratings/standing.mjs'
import { plural } from '../../domain/model'
import type { Entry, Project } from '../../domain/work'
import { titles } from './Scores'

// Old rates and rates that nobody checked stay visible, apart from those that count.
export const groups: { title: string; about: string; states: Standing[] }[] = [
  {
    title: 'Active',
    about: 'Somebody else came to the same answers, and the code is still the same. Only these count.',
    states: ['active'],
  },
  {
    title: 'Waiting for a review',
    about: 'Somebody who did not make the comparison has to come to the same answers.',
    states: ['disputed', 'unreviewed'],
  },
  { title: 'Out of date', about: 'They were right once, and have to be compared again.', states: ['outdated'] },
  {
    title: 'Not finished',
    about: 'Something is missing, so there is no rate yet.',
    states: ['planned', 'invalid'],
  },
]

type Check = NonNullable<Entry['checks']>[number]
type List = { title: string; items: { text: string; note?: string }[]; good?: boolean }

// How many of the best do it, and what is missing here.
const gap = ({ text, about, own, best }: Check) => ({
  text,
  note:
    `${titles[about][0]} · ${best.filter(({ does }) => does !== 'no').length} of ${best.length} do it` +
    (own === 'partly' ? ', this project partly' : ''),
})

// What somebody has to know about a rating, the most urgent first.
export function listsOf(project: Project, rating: Entry, now: number): List[] {
  const { doubts, behind, ahead, ideas } = rateOf(project, rating)
  const standing = standingOf(project, rating, now)
  const plain = (texts: string[]) => texts.map((text) => ({ text }))
  if (standing === 'planned')
    return [
      {
        title: 'These criteria are fixed and wait for answers',
        items: plain(openChecks(rating).map((c) => c.text)),
      },
    ]
  if (standing === 'invalid') return [{ title: 'It has no rate, because', items: plain(doubts) }]
  const { disputes, unfair } = reviewOf(project, rating)
  const name = (who: string) =>
    who === 'own' ? 'this project' : nameOf(referencesOf(project, rating).find(({ id }) => id === who)!)
  const lists = [
    { title: 'It does not count any more', items: plain(agedBy(project, rating, now)) },
    {
      title: 'The review came to other answers',
      items: [
        ...unfair.map(({ key, note }) => ({ text: `The ${key} are not fair`, note })),
        ...disputes.map(({ check, who, does, second }) => ({
          text: check.text,
          note: `For ${name(who)}: ${does}, and the review says ${second.does}${second.note ? '. ' + second.note : ''}`,
        })),
      ],
    },
    { title: 'What the best do better', items: behind.map(gap) },
    { title: 'Ideas that the others have', items: ideas.map(gap) },
    { title: 'Ahead of all three', items: ahead.map(({ text, note }) => ({ text, note })), good: true },
  ]
  return lists.filter(({ items }) => items.length)
}

// One word is not enough for a rate that nobody checked completely.
export function reviewedSoFar(project: Project, rating: Entry) {
  const { open, agreed, disputes, undecided } = reviewOf(project, rating)
  const all = open.length + agreed + disputes.length
  if (!open.length && !undecided.length) return ''
  return agreed + disputes.length ? `${all - open.length} of ${plural(all, 'answer')} reviewed` : ''
}
