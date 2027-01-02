import { test } from 'node:test'
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { from } from '../desktop/bridge/project/schema.mjs'
import { doubtsAbout } from '../desktop/bridge/ratings/doubts.mjs'
import { rateOf } from '../desktop/bridge/ratings/score.mjs'
import { agent, setup } from './agent.mjs'
import * as rating from './rating.mjs'

const { answers, at, best, compare, confirm, criteria, no, partly, plan, references, result, shop, yes } = rating

test('each repository gets three rates for what it builds a part with, and one for what only it does', async (t) => {
  const { me, read, first } = await shop(t)
  const { rated } = await compare(me)
  assert.deepEqual(rated.score, { rate: 5.9, ready: 6.1, mature: 8, advanced: 3.6, innovation: 4 })
  assert.deepEqual([rated.state, rated.commit], ['unreviewed', first])
  assert.deepEqual(
    rated.best.map(({ title, technology, score }) => [title, technology, ...Object.values(score)]),
    [
      // Alpha is the only one that runs for years, and partly the only one that speaks many languages.
      ['alpha', 'Rust', 8.8, 10, 9.5, 6.8, 5.5],
      ['beta', 'Go', 8.6, 10, 7, 8.7, 4],
      ['gamma', 'PHP', 5.3, 7.8, 7, 1, 1],
    ]
  )
  // What would raise the rate most comes first, with the places to read. Ideas of the others stand apart.
  assert.deepEqual(
    rated.they_do_better.map(({ criterion, about, see }) => [criterion, about, see.length]),
    [
      ['Predicts the stock', 'advanced', 2],
      ['Repeats failed calls', 'ready', 2],
      ['Runs for years', 'mature', 1],
      ['Holds the stock', 'ready', 3],
      ['Speaks many languages', 'advanced', 1],
    ]
  )
  assert.deepEqual(
    rated.ideas.map(({ criterion }) => criterion),
    ['Reads a list on paper']
  )
  assert.deepEqual(rated.ahead, ['Knows every currency', 'Sorts the cart by shelf'])
  await assert.rejects(me.call('rate', { id: 'rating1', score: 10 }), /Unknown: score/)
  const { id } = (
    await compare(me, { title: 'Stock' }, { answers: answers.map((a, i) => (i < 9 ? { ...a, own: yes } : a)) })
  ).rated
  const same = (own) => answers.filter((_, place) => place < 9).map(({ text }) => ({ text, own, note: 'Here' }))
  const own = (about) => ({
    id,
    answers: same(no).map((a, i) => (criteria[i].about === about ? { ...a, own: yes } : a)),
  })
  // Somebody without a flaw gets a second look, and so does an aspect of this project.
  assert.match((await me.call('rate', own('ready'))).look_again, /this project about ready\. Look/)
  assert.equal((await me.call('rate', { id, answers: same(no) })).look_again, undefined)
  const perfect = await me.call('rate', { id, answers: same(yes) })
  assert.match(perfect.look_again, /Nothing is missing in this project\. Look once more/)
  assert.equal(perfect.rated.score.rate, 10)
  // The weakest part comes first.
  const list = await me.call('rate')
  assert.deepEqual(
    list.ratings.map(({ score }) => score.rate),
    [5.9, 10]
  )
  // All parts use the same three repositories. One at another version is another one.
  assert.equal(read().references.length, 3)
  const [alpha, ...others] = references
  await me.call('rate', { ...plan, title: 'Coupons', references: [{ ...alpha, version: 'v0' }, ...others] })
  assert.deepEqual(
    read().references.map(({ version }) => version),
    ['v1', 'v2', 'v3', 'v0']
  )
})

test('whoever chooses the repositories and the criteria has to say why', async (t) => {
  const { me, read } = await shop(t)
  await me.call('project_start')
  const refused = async (change, reason) => {
    await assert.rejects(me.call('rate', { ...plan, ...change }), reason)
    assert.equal(read().ratings, undefined)
    assert.equal(read().references, undefined)
  }
  const [alpha, ...others] = references
  const one = (change) => ({ references: [{ ...alpha, ...change }, ...others] })
  await refused({ references: others }, /exactly 3 different repositories, but has 2/)
  // One repository at two versions is still one.
  await refused({ references: [alpha, { ...alpha, version: 'v9' }, others[1]] }, /exactly 3 different.*has 2/)
  await refused(one({ why: undefined }), /Say in why "alpha" is comparable and one of the best for this part/)
  await refused(one({ version: undefined }), /tag or commit/)
  await refused(one({ link: 'http://git.example/alpha/shop' }), /https/)
  await refused({ search: undefined }, /Say in search where and how you looked/)
  const [delta, epsilon] = plan.considered
  await refused({ considered: undefined }, /at least 2 other repositories.*It has 0/)
  await refused({ considered: [delta, delta] }, /It has 1/)
  // One of the three best is no other one.
  await refused({ considered: [delta, { ...epsilon, link: alpha.link + '/' }] }, /It has 1/)
  await refused({ considered: [delta, { ...epsilon, why: undefined }] }, /considered must be a list/)
  await refused({ considered: [delta, epsilon, { ...delta, link: 'nonsense' }] }, /"delta" in considered needs/)
  await refused({ nodes: undefined }, /Name the part in nodes/)
  await refused({ nodes: ['shop/wish.ts'] }, /no commit here has shop\/wish.ts/)
  await refused({ criteria: criteria.slice(1) }, /at least 3 criteria about ready, but has 2/)
  await refused({ criteria: criteria.slice(0, -1) }, /at least 3 criteria about innovation, but has 2/)
  await refused(
    { criteria: [{ ...criteria[0], why: undefined }, ...criteria.slice(1)] },
    /say in why this matters/
  )
  await refused({ criteria: [...criteria, criteria[3]] }, /"Opens old orders" appears twice/)
  await refused(
    { criteria: [{ ...criteria[0], about: 'pretty' }, ...criteria.slice(1)] },
    /"about": ready\|mature/
  )
  await refused(
    { criteria: [{ ...criteria[0], own: yes }, ...criteria.slice(1)] },
    /holds only text, about and why/
  )
  await assert.rejects(me.save('ratings', { title: 'Perfect' }), /Use rate/)
  await assert.rejects(me.save('references', { title: 'Perfect' }), /Use rate/)
  // The same repository serves another part for another reason.
  await me.call('rate', plan)
  await me.call('rate', { ...plan, title: 'Stock', references: [{ ...alpha, why: 'Counts best.' }, ...others] })
  const { ratings, references: known } = read()
  assert.deepEqual([known.length, ratings.map(({ chosen }) => chosen[0].why)], [3, [alpha.why, 'Counts best.']])
})

test('answers without a source, or in favor of somebody, do not count', async (t) => {
  const { me, read } = await shop(t)
  await me.call('rate', plan)
  const refused = async (change, reason) => {
    await assert.rejects(me.call('rate', { id: 'rating1', ...result, ...change }), reason)
    assert.equal(read().ratings[0].rated_at, undefined)
  }
  const [first, ...others] = answers
  const linked = (does, link) => ({
    answers: [{ ...first, best: [{ does, link }, ...first.best.slice(1)] }, ...others],
  })
  await refused({ technology: undefined }, /Say in technology/)
  await refused({ uses: undefined }, /Say in uses what "alpha" builds this part with/)
  await refused({ uses: [{ technology: 'Rust' }, ...result.uses.slice(1)] }, /uses: the link for "alpha"/)
  await refused({ uses: result.uses.slice(1) }, /one answer for each of the 3 references/)
  await refused({ answers: others }, /"Counts in cents": say in own/)
  await refused(
    { answers: [{ ...first, best: undefined }, ...others] },
    /"Counts in cents" says nothing about "alpha"/
  )
  for (const link of [
    undefined,
    'nonsense',
    'https://git.example/alpha/shop',
    'https://git.example/alpha/shop/blob/main/src/a.ts',
    'https://git.example/alpha/shop-old/blob/v1/src/a.ts',
    'https://git.example/alpha/shop/../other/blob/v1/src/a.ts',
    'https://else.example/alpha/shop/blob/v1/src/a.ts',
  ])
    // A no needs its source like a yes, so that nobody gets one without a look.
    for (const does of [yes, no])
      await refused(linked(does, link), /has to lead into https:\/\/git.example\/alpha\/shop at v1/)
  for (const own of [yes, no])
    await refused({ answers: [{ ...first, own, note: undefined }, ...others] }, /where you looked in this project/)
  await refused({ answers: [{ ...first, own: 'very' }, ...others] }, /"own": yes\|partly\|no/)
  const change = (about, own, ...does) => ({
    answers: answers.map((a, i) => (criteria[i].about === about ? { ...a, own, best: best(...does) } : a)),
  })
  await refused(change('mature', yes, no, no, no), /None of the criteria about mature/)
  // Criteria that only one of the four meets say more about the one who chose them.
  const only = (own, ...does) => ({
    answers: answers.map((a, i) => (i % 3 < 2 && i < 8 ? { ...a, own, best: best(...does) } : a)),
  })
  await refused(only(no, no, no, yes), /It favors "gamma": [67] of 9 criteria are.*at most 3/)
  await refused(only(yes, no, no, no), /It favors this project: 6 of 9 criteria are/)
  await refused(change('innovation', yes, no, no, no), /this project: 3 of 3 criteria about innovation.*at most 1/)
  const { tools } = await me.ask('tools/list')
  const { description } = tools.find(({ name }) => name === 'rate')
  assert.match(description, /Be honest.*favor none of them, also not this/)
  await me.call('rate', { id: 'rating1', ...result, ...linked(yes, 'https://git.example/alpha/shop/tree/v1') })
})

test('innovation has a rate of its own and leaves the others alone', async (t) => {
  const { me } = await shop(t)
  const first = (await compare(me)).rated.score
  const extra = ['Folds the bag', 'Warms the milk', 'Sings'].map((text) => ({
    text,
    about: 'innovation',
    why: 'New.',
  }))
  const own = (text, own, ...does) => rating.answer({ text, own, does })
  await me.call('rate', { id: 'rating1', criteria: [...criteria, ...extra], why: 'Three more ideas came up.' })
  const answer = (...own) => me.call('rate', { id: 'rating1', answers: own })
  const more = await answer(
    own('Folds the bag', yes, no, no, no),
    own('Warms the milk', partly, no, no, no),
    own('Sings', yes, yes, no, no)
  )
  assert.deepEqual(more.rated.score, { ...first, innovation: 8.5 })
  // What a second one does as well is nothing new any more, and 10 is the most.
  const all = await answer(own('Warms the milk', yes, no, no, no), own('Sings', no, no, no, no))
  assert.equal(all.rated.score.innovation, 10)
})

test('a correction changes only the answers that it names', async (t) => {
  const { me, read, file } = await shop(t)
  const you = await agent(t, file, 'you')
  await compare(me)
  await assert.rejects(me.call('rate', plan), /rating1 rates "Cart" already/)
  await you.call('rate', { id: 'rating1' })
  const better = { text: 'Repeats failed calls', own: yes, note: 'Since today' }
  const { rated } = await me.call('rate', { id: 'rating1', answers: [better] })
  assert.deepEqual([rated.score.ready, rated.score.mature], [8.3, 8])
  assert.deepEqual([read().ratings[0].checks.length, read().ratings[0].technology], [12, 'TypeScript'])
  await assert.rejects(you.call('rate', { id: 'rating1', answers: [better] }), /changed.*Read it again first/)
  await assert.rejects(you.call('rate', { id: 'rating1', answers: [better] }), /changed.*Read it again first/)
  await assert.rejects(me.call('rate', { id: 'rating7', text: 'x' }), /ratings has no "rating7"/)
  // A rate that somebody improves by hand does not count, and neither does one with a changed repository.
  const swapped = read()
  swapped.references[0].stars = 9e6
  const other = from(swapped)
  assert.match(doubtsAbout(other, other.get('ratings', 'rating1'))[0], /changed "alpha" by hand/)
  const data = read()
  data.ratings[0].checks.forEach((c) => (c.own = yes))
  const project = from(data)
  assert.match(doubtsAbout(project, project.get('ratings', 'rating1'))[0], /by hand/)
  assert.equal(rateOf(project, project.get('ratings', 'rating1')).score, undefined)
  const saved = read()
  writeFileSync(file, JSON.stringify(data))
  const { gaps } = await me.call('project_check')
  assert.ok(gaps.some(({ section, text }) => section === 'ratings' && /Does not count: .*by hand/.test(text)))
  writeFileSync(file, JSON.stringify(saved))
  await me.call('project_remove', { part: 'ratings', id: 'rating1' })
  assert.deepEqual(read().references, [])
})

test('somebody who comes back hears about a new rating, and not about each of its repositories', async (t) => {
  const { me, file } = await shop(t)
  const you = await agent(t, file, 'you')
  await you.call('project_start')
  await you.call('project_end', { summary: 'Waits.' })
  await you.end()
  await compare(me)
  const { news } = await (await agent(t, file, 'you')).call('project_start')
  assert.deepEqual(
    news.map(({ part, title }) => [part, title]),
    [['ratings', 'Cart']]
  )
})

test('work on a rated part is compared once it is done', async (t) => {
  const { me, file } = await shop(t)
  const you = await agent(t, file, 'you')
  await compare(you)
  await confirm(me, 'rating1')
  const evidence = [{ title: 'npm test', kind: 'test', result: 'passed' }]
  await me.save('tasks', { title: 'Translate', nodes: ['shop/cart.ts::total'] })
  await me.save('tasks', { title: 'Ship it', nodes: ['shop/post.ts'] })
  await you.call('rate', { ...plan, title: 'Stock' })
  const claimed = await me.call('task_claim', { id: 'task1' })
  assert.match(claimed.next, /write your own code, and answer its criteria.*once your work is in a commit/)
  // A comparison without answers teaches nothing yet.
  const [lesson, ...others] = claimed.ratings
  assert.deepEqual([others, lesson.score.rate, lesson.they_do_better[0].see], [[], 5.9, [at(0), at(1)]])
  assert.deepEqual(
    [lesson.state, lesson.best.map(({ technology }) => technology)],
    ['active', ['Rust', 'Go', 'PHP']]
  )
  // Without new answers everybody sees that the rate is old.
  const first = await me.call('task_report', { id: 'task1', status: 'done', evidence })
  assert.match(first.compare, /rating1 "Cart".*no longer counts.*rate/)
  const { gaps } = await me.call('project_check')
  assert.ok(gaps.some(({ section, text }) => section === 'ratings' && /task1 "Translate" changed it/.test(text)))
  const started = (await me.call('project_start')).ratings.find(({ id }) => id === 'rating1')
  assert.deepEqual([started.state, /task1/.test(started.out_of_date)], ['outdated', true])
  // A new summary is no new comparison.
  await me.call('rate', { id: 'rating1', text: 'Still the same' })
  assert.equal((await me.call('rate', { id: 'rating1' })).state, 'outdated')
  await you.call('rate', { id: 'rating1' })
  await you.call('rate', { id: 'rating1', answers })
  assert.equal((await me.call('rate', { id: 'rating1' })).out_of_date, undefined)
  // Other work hears nothing about it.
  const other = await me.call('task_claim', { id: 'task2' })
  assert.deepEqual([other.ratings, /rate/.test(other.next)], [undefined, false])
  const second = await me.call('task_report', { id: 'task2', status: 'done', evidence })
  assert.equal(second.compare, undefined)
  assert.equal((await me.call('rate', { id: 'rating1' })).out_of_date, undefined)
})

test('a part and the symbols that show something have to be on the map', async (t) => {
  const { me, file } = await shop(t)
  const source = file.replace('.project.json', '.json')
  const nodes = [
    { id: 'shop/cart.ts', label: 'cart.ts', type: 'file' },
    { id: 'shop/cart.ts::total', label: 'total()', type: 'function', parent: 'shop/cart.ts' },
  ]
  writeFileSync(source, JSON.stringify({ version: 1, project: 'shop', nodes, edges: [] }))
  const packed = spawnSync('target/debug/cfn-pack', [source, file.replace('.project.json', '.cfn')])
  assert.equal(packed.status, 0, String(packed.stderr))
  await assert.rejects(me.call('rate', { ...plan, nodes: ['shop/post.ts'] }), /The map has no "shop\/post.ts"/)
  const showing = (at) => ({ answers: [{ ...answers[0], note: undefined, at }, ...answers.slice(1)] })
  await assert.rejects(compare(me, {}, showing('shop/cart.ts::sum')), /The map has no "shop\/cart.ts::sum"/)
  const { rated } = await me.call('rate', { id: 'rating1', ...result, ...showing('shop/cart.ts::total') })
  assert.equal(rated.score.rate, 5.9)
})

test('without a repository there is no commit that a rate could belong to', async (t) => {
  const { me } = await setup(t)
  await assert.rejects(me.call('rate', plan), /A rate belongs to a commit of this project/)
})
