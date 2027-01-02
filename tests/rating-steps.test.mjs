import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { from } from '../desktop/bridge/project/schema.mjs'
import { overall, standingOf } from '../desktop/bridge/ratings/standing.mjs'
import { agent } from './agent.mjs'
import { answers, compare, confirm, criteria, no, partly, plan, references, result, shop, yes } from './rating.mjs'

const DAY = 24 * 60 * 60 * 1000
const stateIn = (read, now) => {
  const project = from(read())
  return standingOf(project, project.get('ratings', 'rating1'), now)
}

test('criteria and repositories are fixed before anybody answers', async (t) => {
  const { me, read } = await shop(t)
  await assert.rejects(me.call('rate', { ...plan, ...result }), /First fix the criteria and the repositories/)
  await assert.rejects(
    me.call('rate', { title: 'Cart', ...result }),
    /Fix the criteria and the repositories first, and pass the id/
  )
  const fixed = await me.call('rate', plan)
  assert.deepEqual([fixed.planned, fixed.waits_for_answers.length], ['rating1', 12])
  assert.equal(stateIn(read), 'planned')
  const shown = await me.call('rate', { id: 'rating1' })
  assert.deepEqual([shown.state, shown.waits_for_answers, shown.score], ['planned', 12, undefined])
  // As long as nobody has seen an answer, a better criterion needs no excuse.
  const other = { text: 'Shows the tax', about: 'ready', why: 'The law asks for it.' }
  await me.call('rate', { id: 'rating1', criteria: [other, ...criteria.slice(1)] })
  await me.call('rate', { id: 'rating1', criteria })
  assert.equal(read().ratings[0].changes, undefined)
  const foreign = [...answers, { ...answers[0], text: 'Shows the tax' }]
  await assert.rejects(
    me.call('rate', { id: 'rating1', ...result, answers: foreign }),
    /"Shows the tax" is none of the criteria that were fixed on 20/
  )
  await assert.rejects(
    me.call('rate', { id: 'rating1', ...result, answers: [{ ...answers[0], about: 'mature' }] }),
    /about and why belong to the criteria/
  )
  // Who sent answers knows them, also when they were refused. From now on a change needs a reason.
  await assert.rejects(me.call('rate', { id: 'rating1', ...result, answers: answers.slice(1) }), /say in own/)
  const changed = { id: 'rating1', criteria: [other, ...criteria.slice(1)] }
  await assert.rejects(
    me.call('rate', changed),
    /somebody answered them since. Say in why.*Criterion removed: Counts in cents \(ready\)\. Criterion added: Shows the tax/
  )
  assert.equal(read().ratings[0].checks[0].text, 'Counts in cents')
  await me.call('rate', { ...changed, why: 'Cents are a matter of course.' })
  const [change] = read().ratings[0].changes
  assert.deepEqual([change.by, change.why], ['me', 'Cents are a matter of course.'])
  // The same criteria again are no change.
  await me.call('rate', { ...changed, search: 'Searched once more.' })
  assert.equal(read().ratings[0].changes.length, 1)
})

test('a later change keeps the other answers, and everybody sees it', async (t) => {
  const { me, read, file } = await shop(t)
  const you = await agent(t, file, 'you')
  await compare(me)
  await confirm(you, 'rating1')
  assert.equal(stateIn(read), 'active')
  await me.call('rate', { id: 'rating1' })
  // Without the criterion that it fails, this project looks better. That stays visible, and the review starts again.
  const easier = criteria.filter(({ text }) => text !== 'Splits the bill')
  await assert.rejects(
    me.call('rate', { id: 'rating1', criteria: easier, why: 'x' }),
    /3 criteria about innovation/
  )
  const more = [...criteria, { text: 'Prints a receipt', about: 'ready', why: 'Some ask for it.' }]
  const without = more.filter(({ text }) => text !== 'Repeats failed calls')
  const { waits_for_answers: open } = await me.call('rate', { id: 'rating1', criteria: without, why: 'Seldom.' })
  assert.deepEqual([open, stateIn(read)], [['Prints a receipt'], 'planned'])
  const receipt = { ...answers[0], text: 'Prints a receipt' }
  const { rated } = await me.call('rate', { id: 'rating1', answers: [receipt] })
  assert.deepEqual([rated.score.ready, rated.state], [8.5, 'unreviewed'])
  const sheet = await you.call('rate_review')
  assert.match(sheet.changed_after_the_answers[0].text, /removed: Repeats failed calls.*added: Prints a receipt/)
  assert.deepEqual([sheet.decide, sheet.criteria.map(({ text }) => text)], [['criteria'], ['Prints a receipt']])
  // Another repository needs answers of its own, and the one that nobody names any more goes away.
  const delta = { title: 'delta', link: 'https://git.example/delta', version: 'abc123', why: 'Grew a lot.' }
  const now = [{ id: 'reference1' }, { id: 'reference2' }, delta]
  await assert.rejects(me.call('rate', { id: 'rating1', references: now, why: 'x' }), /at least 2 other/)
  const considered = [{ ...plan.considered[1] }, { title: 'gamma', link: references[2].link, why: 'Fell asleep.' }]
  const swapped = { id: 'rating1', references: now, considered }
  await assert.rejects(me.call('rate', swapped), /Repositories: alpha, beta, gamma → alpha, beta, delta/)
  await me.call('rate', { ...swapped, why: 'It is better by now.' })
  await assert.rejects(me.call('rate', { id: 'rating1', answers: [receipt] }), /what "delta" builds/)
  const link = 'https://git.example/delta/src/a.ts?id=abc123'
  const all = [...answers.filter(({ text }) => text !== 'Repeats failed calls'), receipt]
  const again = all.map((a) => ({ text: a.text, best: [...a.best.slice(0, 2), { does: yes, link }] }))
  const uses = [...result.uses.slice(0, 2), { technology: 'Zig', link }]
  // What only one of the four did before is nothing new when delta does it as well.
  await me.call('rate', { id: 'rating1', uses, answers: again })
  const shown = await me.call('rate', { id: 'rating1' })
  assert.deepEqual([shown.best[2].technology, shown.changes.length], ['Zig', 2])
  assert.deepEqual(
    read().references.map(({ title }) => title),
    ['alpha', 'beta', 'delta']
  )
  // Two results from different criteria or repositories are marked as such.
  const measures = read().ratings[0].history.map(({ measure }) => measure)
  assert.deepEqual([measures.length, new Set(measures).size], [3, 3])
})

test('somebody else has to come to the same answers, without seeing them', async (t) => {
  const { me, read, file, store } = await shop(t)
  const you = await agent(t, file, 'you')
  assert.match((await you.call('rate_review')).next, /No rating waits/)
  await me.call('rate', plan)
  await assert.rejects(you.call('rate_review', { id: 'rating1', answers: [] }), /nothing to review yet.*planned/)
  await me.call('rate', { id: 'rating1', ...result })
  assert.equal(overall(store.read()).score, undefined)
  // Neither its author nor somebody who works on the part can judge it.
  assert.deepEqual([(await me.call('rate_review')).waiting, (await me.call('rate_review')).id], [1, undefined])
  await assert.rejects(confirm(me, 'rating1'), /You made this comparison yourself/)
  await assert.rejects(
    me.call('rate_review', { id: 'rating1', criteria: { fair: 'yes' } }),
    /You made this comparison yourself/
  )
  const worker = await agent(t, file, 'worker')
  await worker.save('tasks', { title: 'Retry', nodes: ['shop/cart.ts::total'] })
  await worker.call('task_claim', { id: 'task1' })
  await assert.rejects(worker.call('rate_review', { id: 'rating1' }), /You worked on this part/)
  // The sheet names the questions and the sources, and not what the comparison says.
  const sheet = await you.call('rate_review')
  assert.deepEqual(
    [sheet.id, sheet.criteria.length, sheet.criteria[0].best.length, sheet.decide],
    ['rating1', 12, 3, ['criteria', 'repositories']]
  )
  assert.ok(!/"(does|own)":"(yes|partly|no)"|In cart\.ts|"score"/.test(JSON.stringify(sheet)))
  assert.deepEqual([sheet.repositories[0].why, sheet.considered.length], [references[0].why, 2])
  const wrong = (given, reason) => assert.rejects(you.call('rate_review', { id: 'rating1', ...given }), reason)
  await wrong({ answers: [{ text: 'Sings', own: yes }] }, /none of the criteria/)
  await wrong({ answers: [{ text: 'Counts in cents', own: 'maybe' }] }, /own is yes, partly, no/)
  await wrong({ answers: [{ text: 'Counts in cents', best: [yes, yes, yes, yes] }] }, /in the order of the rep/)
  await wrong({ criteria: { fair: 'no' } }, /Say in note what is not fair/)
  // A part of the answers is a start.
  const begun = await you.call('rate_review', {
    id: 'rating1',
    repositories: { fair: 'yes' },
    answers: [{ text: 'Counts in cents', own: yes, best: [yes, yes, yes] }],
  })
  assert.deepEqual([begun.state, begun.agreed, begun.open], ['unreviewed', 4, 45])
  // Every other answer is named, with its source and the note of the reviewer.
  const others = { 'Holds the stock': { own: no }, 'Opens old orders': { does: [yes, partly, yes] } }
  const first = await confirm(you, 'rating1', { others })
  assert.deepEqual([first.state, first.agreed, first.open], ['disputed', 46, 0])
  assert.deepEqual(
    first.differ.map(({ criterion, about, comparison, review }) => [criterion, about, comparison, review]),
    [
      ['Holds the stock', 'this project', partly, no],
      ['Opens old orders', 'beta', yes, partly],
    ]
  )
  assert.equal(overall(store.read()).score, undefined)
  // The author gives in on one answer, and the reviewer on the other.
  await assert.rejects(me.call('rate', { id: 'rating1', answers: [answers[1]] }), /Read it again first/)
  assert.equal((await me.call('rate', { id: 'rating1' })).review.differ.length, 2)
  const less = await me.call('rate', { id: 'rating1', answers: [{ ...answers[1], own: no }] })
  assert.deepEqual([less.rated.state, less.rated.score.ready], ['disputed', 4.4])
  const last = await you.call('rate_review', {
    id: 'rating1',
    answers: [{ text: 'Opens old orders', best: [null, yes, null], note: 'In migrate.go' }],
  })
  assert.deepEqual([last.state, last.score.rate, last.overall.rate], ['active', 5.3, 5.3])
  assert.match((await you.call('rate_review', { id: 'rating1' })).next, /reviewed it already/)
  const { history } = read().ratings[0]
  assert.deepEqual(
    history.map(({ rate, reviewed_by }) => [rate, reviewed_by]),
    [
      [5.9, undefined],
      [5.3, ['you']],
    ]
  )
  // When the author gives in to the last other answer, the result is confirmed as well.
  await you.call('rate_review', { id: 'rating1', answers: [{ text: 'Knows every currency', own: partly }] })
  await me.call('rate', { id: 'rating1' })
  const given = await me.call('rate', { id: 'rating1', answers: [{ ...answers[5], own: partly }] })
  assert.deepEqual([given.rated.state, given.next], ['active', undefined])
  assert.deepEqual([read().ratings[0].history.at(-1).reviewed_by, read().ratings[0].history.length], [['you'], 3])
  // Who reviewed it and then takes part is no independent reviewer any more.
  await you.call('rate', { id: 'rating1' })
  await you.call('rate', { id: 'rating1', answers: [{ ...answers[0], note: 'Seen' }] })
  assert.equal(stateIn(read), 'unreviewed')
})

test('the owner ends a dispute', async (t) => {
  const { me, read, file, decide } = await shop(t)
  const you = await agent(t, file, 'you')
  await compare(me)
  const others = { 'Holds the stock': { own: no }, 'Opens old orders': { does: [yes, no, yes] } }
  await confirm(you, 'rating1', { others, criteria: { fair: 'no', note: 'Nothing about speed.' } })
  const { gaps } = await me.call('project_check')
  assert.ok(gaps.some(({ section, text }) => section === 'ratings' && /another answer/.test(text)))
  const said = await decide('n', 'I tried it.', 'y', 'y')
  assert.match(said, /"Holds the stock" in this project.*\n.*me says: partly.*\n.*\n.*you says: no/)
  assert.match(
    said,
    /"Opens old orders" in beta\n  me says: yes\n  source: https:.*\n  you says: no\n.*Is "yes" right/
  )
  assert.match(said, /The criteria of ratings rating1 "Cart" are not fair, says you\n  why: Nothing about speed/)
  const [rating] = read().ratings
  assert.deepEqual(rating.review.answers.find(({ text }) => text === 'Holds the stock').own.note, 'I tried it.')
  assert.deepEqual([rating.checks[1].own, rating.checks[3].best[1].does, rating.by], [no, yes, 'me'])
  assert.deepEqual([stateIn(read), rating.history.at(-1).rate], ['active', 5.3])
  // When the owner agrees that they are not fair, they have to change.
  await you.call('rate_review', { id: 'rating1', repositories: { fair: 'no', note: 'Delta is better.' } })
  await decide('n')
  assert.equal(stateIn(read), 'disputed')
  assert.match(await decide(), /Nothing waits for you/)
})

test('a rate belongs to a commit and gets old with its code', async (t) => {
  const { me, read, file, folder, commit, first } = await shop(t)
  const you = await agent(t, file, 'you')
  writeFileSync(join(folder, 'shop/cart.ts'), 'let total = 1\n')
  await me.call('rate', plan)
  await assert.rejects(me.call('rate', { id: 'rating1', ...result }), /shop\/cart.ts has changes that are in none/)
  const second = commit({ 'shop/cart.ts': 'let total = 1\n' })
  assert.equal((await me.call('rate', { id: 'rating1', ...result })).rated.commit, second)
  await confirm(you, 'rating1')
  // Other code changes nothing about it.
  commit({ 'shop/post.ts': 'send(2)\n' })
  await you.call('project_start')
  assert.deepEqual([stateIn(read), read().ratings[0].moved_to], ['active', undefined])
  await me.call('rate', { id: 'rating1' })
  assert.equal((await me.call('rate', { id: 'rating1', answers: [answers[0]] })).rated.commit, second)
  const third = commit({ 'shop/cart.ts': 'let total = 2\n' })
  const late = { id: 'rating1', answers: [{ text: 'Counts in cents', own: yes }] }
  await assert.rejects(you.call('rate_review', late), /code of this part changed since/)
  const { gaps, ratings } = await you.call('project_start')
  assert.equal(read().ratings[0].moved_to, third)
  assert.match(ratings[0].out_of_date, new RegExp('changed by commit ' + third.slice(0, 7)))
  assert.ok(gaps.some(({ section, text }) => section === 'ratings' && /Answer its criteria again/.test(text)))
  assert.deepEqual([stateIn(read), overall(from(read())).score], ['outdated', undefined])
  assert.equal(overall(from(read())).counts.outdated, 1)
  // Each answer about this project has to be given again. The others stand at their version and stay reviewed.
  await me.call('rate', { id: 'rating1' })
  const own = answers.map(({ text, own, note }) => ({ text, own: text === 'Runs for years' ? yes : own, note }))
  await assert.rejects(
    me.call('rate', { id: 'rating1', answers: own.slice(1) }),
    /changed since .*Answer own again for "Counts in cents"/
  )
  const { rated } = await me.call('rate', { id: 'rating1', answers: own })
  assert.deepEqual([rated.commit, rated.state, rated.score.mature], [third, 'unreviewed', 10])
  const sheet = await you.call('rate_review')
  assert.deepEqual([sheet.decide, sheet.criteria.length, sheet.criteria.some(({ best }) => best)], [[], 12, false])
  await confirm(you, 'rating1', { others: { 'Runs for years': { own: yes } } })
  const shown = await me.call('rate', { id: 'rating1' })
  // Every commit that changed this part is there. Nobody rated the first one, so it stays empty.
  assert.deepEqual(
    shown.history.map(({ commit, rate, reviewed_by, change }) => [commit, rate, reviewed_by, change]),
    [
      [
        third,
        6.5,
        ['you'],
        { kind: 'improvement', by: 0.6, since: second, better: ['Runs for years'], worse: [] },
      ],
      [second, 5.9, ['you'], { kind: 'first' }],
      [first, null, undefined, undefined],
    ]
  )
  // A comparison does not last forever, because the other repositories go on.
  const now = Date.parse(read().ratings[0].rated_at)
  assert.deepEqual([stateIn(read, now + 179 * DAY), stateIn(read, now + 181 * DAY)], ['active', 'outdated'])
})

test('a part that is gone, or another part, has no rate any more', async (t) => {
  const { me, read, file, folder, commit } = await shop(t)
  const you = await agent(t, file, 'you')
  await compare(me)
  await me.call('rate', { ...plan, title: 'Post', nodes: ['shop/post.ts'] })
  await me.call('rate', { id: 'rating1', nodes: ['shop/post.ts'], why: 'It moved.' })
  const [{ files, checks }] = read().ratings
  assert.deepEqual([files, checks.some(({ own }) => own), checks[0].best.length], [['shop/post.ts'], false, 3])
  assert.equal(stateIn(read), 'planned')
  await me.call('rate', { id: 'rating1', ...result })
  // A folder holds everything in it, and a file that nobody added counts as well.
  await me.call('rate', { ...plan, title: 'Shop', nodes: ['shop'] })
  writeFileSync(join(folder, 'shop/new.ts'), '')
  await assert.rejects(me.call('rate', { id: 'rating3', ...result }), /shop\/new.ts has changes that are in none/)
  commit({ 'shop/new.ts': 'x' })
  await me.call('rate', { id: 'rating3', ...result })
  const gone = commit({ 'shop/post.ts': '' })
  await you.call('project_start')
  assert.deepEqual(
    read().ratings.map(({ moved_to }) => moved_to),
    [gone, undefined, gone]
  )
  assert.ok(readFileSync(file, 'utf8').includes(gone))
})
