import { test } from 'node:test'
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { from } from '../desktop/bridge/project/schema.mjs'
import { sealOf } from '../desktop/bridge/project/seal.mjs'
import { put } from '../desktop/bridge/project/store.mjs'
import { doubtsAbout } from '../desktop/bridge/ratings/doubts.mjs'
import { commitsOf, progressOf } from '../desktop/bridge/ratings/progress.mjs'
import { rate } from '../desktop/bridge/ratings/rate.mjs'
import { reviewOf, standingOf } from '../desktop/bridge/ratings/standing.mjs'
import { agent } from './agent.mjs'
import { answers, best, compare, confirm, criteria, no, plan, references, result, shop, yes } from './rating.mjs'

const ratingIn = (data) => {
  const project = from(data)
  return [project, project.get('ratings', 'rating1')]
}
const sealed = (entry) => ({ ...entry, seal: sealOf('ratings', entry) })

test('nobody writes a result or a commit by hand', async (t) => {
  const { me, read, file, first } = await shop(t)
  const you = await agent(t, file, 'you')
  await compare(me)
  await confirm(you, 'rating1')
  const ratesOf = (data) => {
    const [project, rating] = ratingIn(data)
    return [
      progressOf(project, rating).map(({ round }) => round?.rate),
      commitsOf(project, [rating]).map(({ score }) => score?.rate),
      standingOf(project, rating),
    ]
  }
  assert.deepEqual(ratesOf(read()), [[5.9], [5.9], 'active'])
  const better = read()
  better.ratings[0].history[0].rate = 9.9
  assert.deepEqual(ratesOf(better), [[undefined], [undefined], 'invalid'])
  // To leave the seal out does not help either.
  delete better.ratings[0].seal
  assert.deepEqual(ratesOf(better), [[undefined], [undefined], 'invalid'])
  const renamed = read()
  renamed.commits[0].title = 'Make everything perfect'
  assert.equal(progressOf(...ratingIn(renamed))[0].title, undefined)
  // The tools read such a commit from Git again.
  for (const change of [(entry) => entry, ({ seal: _, ...entry }) => entry]) {
    writeFileSync(file, JSON.stringify({ ...renamed, commits: renamed.commits.map(change) }))
    await me.call('project_start')
    assert.deepEqual([read().commits[0].id, read().commits[0].title], [first, 'Change'])
    assert.equal(progressOf(...ratingIn(read()))[0].title, 'Change')
  }
})

test('a comparison from before these rules has to begin again', async (t) => {
  const { me, read, file } = await shop(t)
  await compare(me)
  const without = (...keys) => {
    const data = read()
    const entry = Object.fromEntries(Object.entries(data.ratings[0]).filter(([key]) => !keys.includes(key)))
    return { ...data, ratings: [sealed(entry)] }
  }
  assert.deepEqual(doubtsAbout(...ratingIn(read())), [])
  assert.match(doubtsAbout(...ratingIn(without('fixed_at'))).join(), /Nobody fixed its criteria before/)
  assert.match(doubtsAbout(...ratingIn(without('commit'))).join(), /names no commit/)
  writeFileSync(file, JSON.stringify(without('fixed_at', 'search')))
  await me.call('rate', { id: 'rating1' })
  await assert.rejects(
    me.call('rate', { id: 'rating1', answers }),
    /^Error: Fix its criteria and repositories first/
  )
})

test('every answer needs its own source, and the same answers are no new result', async (t) => {
  const { me, read } = await shop(t)
  const { next } = await compare(me)
  assert.match(next, /once somebody else has checked it.*do not review it yourself/)
  await me.call('rate', { id: 'rating1', answers })
  assert.equal(read().ratings[0].history.length, 1)
  // The source of the last answer does not show the new one.
  await assert.rejects(
    me.call('rate', { id: 'rating1', answers: [{ text: 'Holds the stock', own: yes }] }),
    /"Holds the stock": say in at or note where you looked/
  )
  // A change of the criteria that would make the comparison lean to one side is refused.
  const more = ['Folds the bag', 'Warms the milk', 'Sings'].map((text) => ({ text, about: 'ready', why: 'New.' }))
  const own = more.map(({ text }, i) => ({ text, own: no, note: 'Nowhere', best: best(i < 2 ? yes : no, no, no) }))
  await me.call('rate', { id: 'rating1', criteria: [...criteria, ...more], why: 'Three more came up.' })
  await me.call('rate', { id: 'rating1', answers: own })
  // Of these 12, alpha does 4 alone. Of 11 only 3 may be like that.
  const less = [...criteria, ...more].filter(({ text }) => text !== 'Counts in cents')
  await me.call('rate', { id: 'rating1' })
  await assert.rejects(
    me.call('rate', { id: 'rating1', criteria: less, why: 'A matter of course.' }),
    /would not count any more.*favors "alpha": 4 of 11 criteria/
  )
  assert.equal(read().ratings[0].checks.length, 15)
})

test('a review is complete with every answer and both choices, by somebody who had no part in it', async (t) => {
  const { me, read, file, decide } = await shop(t)
  const you = await agent(t, file, 'you')
  const third = await agent(t, file, 'third')
  await compare(me)
  // All answers, but nothing about the criteria and the repositories.
  const open = await confirm(you, 'rating1', { criteria: undefined, repositories: undefined })
  assert.deepEqual([open.state, open.open], ['unreviewed', 2])
  await you.call('rate_review', { id: 'rating1', criteria: { fair: 'yes' }, repositories: { fair: 'yes' } })
  assert.equal(standingOf(...ratingIn(read())), 'active')
  const { gaps } = await me.call('project_check')
  assert.deepEqual(
    gaps.filter(({ section }) => section === 'ratings'),
    []
  )
  // Another choice of repositories is a new choice, and the answers of a criterion that left go with it.
  await me.call('rate', { id: 'rating1' })
  const turned = [references[1], references[0], references[2]]
  await me.call('rate', { id: 'rating1', references: turned, why: 'Beta fits better.' })
  assert.deepEqual(reviewOf(...ratingIn(read())).undecided, ['repositories'])
  const extra = { text: 'Prints a receipt', about: 'ready', why: 'Some ask for it.' }
  const now = [extra, ...criteria.filter(({ text }) => text !== 'Repeats failed calls')]
  await me.call('rate', { id: 'rating1', criteria: now, why: 'Seldom.' })
  const given = { ...answers[0], text: extra.text, best: [1, 0, 2].map((place) => answers[0].best[place]) }
  await me.call('rate', { id: 'rating1', answers: [given] })
  const last = await you.call('rate_review', {
    id: 'rating1',
    criteria: { fair: 'yes' },
    repositories: { fair: 'yes' },
    answers: [{ text: extra.text, own: no, best: [yes, yes, yes] }],
  })
  assert.equal(last.state, 'disputed')
  const reviewed = read().ratings[0].review.answers.map(({ text }) => text)
  assert.deepEqual([reviewed.length, reviewed.includes('Repeats failed calls')], [12, false])
  // The owner agrees with the comparison, so this answer is theirs from now on.
  await decide('y')
  const own = read().ratings[0].review.answers.find(({ text }) => text === extra.text).own
  assert.deepEqual([own.does, own.by, standingOf(...ratingIn(read()))], [yes, 'owner', 'active'])
  assert.deepEqual(read().ratings[0].history.at(-1).reviewed_by.toSorted(), ['owner', 'you'])
  // Who began it stays an author, also when somebody else corrected it last.
  await third.call('rate', { id: 'rating1' })
  await third.call('rate', { id: 'rating1', answers: [{ ...given, note: 'Seen' }] })
  assert.equal(read().ratings[0].by, 'third')
  await assert.rejects(me.call('rate_review', { id: 'rating1' }), /You made this comparison yourself/)
})

test('a comparison during the work already knows it, and the weakest part comes first', async (t) => {
  const { me } = await shop(t)
  await me.save('tasks', { title: 'Retry', nodes: ['shop/cart.ts'] })
  await me.call('task_claim', { id: 'task1' })
  await compare(me, { title: 'Best' }, { answers: answers.map((a, i) => (i < 9 ? { ...a, own: yes } : a)) })
  await compare(me)
  const evidence = [{ title: 'npm test', kind: 'test', result: 'passed' }]
  const { compare: asked } = await me.call('task_report', { id: 'task1', status: 'done', evidence })
  assert.equal(asked, undefined)
  const { ratings } = await me.call('rate')
  assert.deepEqual(
    ratings.map(({ title, state }) => [title, state]),
    [
      ['Cart', 'unreviewed'],
      ['Best', 'unreviewed'],
    ]
  )
})

test('answers that arrive after another change are refused', async (t) => {
  const { me, store, first } = await shop(t)
  await me.call('rate', plan)
  const place = { commit: first, files: ['shop/cart.ts'], top: '' }
  const repo = {
    // While Git answers, somebody else names another part.
    at: () => (store.change((data) => put(data, 'ratings', 'rating1', { files: ['shop'] })), place),
    look: () => ({ moved: [], commits: [] }),
  }
  const late = { id: 'late', unchanged: () => {} }
  const tools = { change: (edit) => store.change(edit), read: () => store.read(), view: from, me: late, repo }
  await assert.rejects(rate(tools, { id: 'rating1', ...result }), /Somebody else changed this rating a moment ago/)
})
