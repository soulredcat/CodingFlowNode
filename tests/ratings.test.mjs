import { test } from 'node:test'
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { from } from '../desktop/bridge/project/schema.mjs'
import { doubtsAbout, overall, rateOf } from '../desktop/bridge/ratings/score.mjs'
import { agent, setup } from './agent.mjs'

const repositories = ['alpha', 'beta', 'gamma'].map((name, place) => ({
  title: name,
  link: 'https://git.example/' + name + '/shop',
  version: 'v' + (place + 1),
  stars: 1000 * (place + 1),
  text: 'Sells things in the same way, and many shops run on it.',
}))
const at = (place, path = 'src/a.ts') => `${repositories[place].link}/blob/v${place + 1}/${path}`
const best = (...answers) => answers.map((does, place) => ({ does, link: at(place) }))
const check = (about, text, own, ...answers) => ({ text, about, own, note: 'In cart.ts', best: best(...answers) })
const [yes, partly, no] = ['yes', 'partly', 'no']
const checks = [
  // Worth 3, 3 and 2. This project gets 3 and 1.5 of these 8.
  check('ready', 'Counts in cents', yes, yes, yes, yes),
  check('ready', 'Holds the stock', partly, yes, yes, yes),
  check('ready', 'Repeats failed calls', no, yes, yes, no),
  // Worth 3, 1 and 0.5. This project gets 3.5 of these 4.5.
  check('mature', 'Opens old orders', yes, yes, yes, yes),
  check('mature', 'Runs for years', no, yes, no, no),
  check('mature', 'Knows every currency', yes, partly, no, no),
  // Worth 1, 0.5 and 2. This project gets 1 of these 3.5.
  check('advanced', 'Works without a network', yes, no, yes, no),
  check('advanced', 'Speaks many languages', no, partly, no, no),
  check('advanced', 'Predicts the stock', no, yes, yes, no),
]
const uses = ['Rust', 'Go', 'PHP'].map((technology, place) => ({ technology, link: at(place, 'README.md') }))
const cart = {
  title: 'Cart',
  technology: 'TypeScript',
  nodes: ['shop/cart.ts'],
  references: repositories,
  uses,
  checks,
}

test('each repository gets three rates for what it builds a part with', async (t) => {
  const { me, read } = await setup(t)
  const { rated, overall: all } = await me.call('rate', cart)
  assert.deepEqual(rated.score, { rate: 5.9, ready: 6.1, mature: 8, advanced: 3.6 })
  assert.deepEqual(all, rated.score)
  assert.deepEqual(
    rated.best.map(({ title, technology, score }) => [title, technology, ...Object.values(score)]),
    [
      ['alpha', 'Rust', 8.8, 10, 9.5, 6.8],
      ['beta', 'Go', 8.6, 10, 7, 8.7],
      ['gamma', 'PHP', 5.3, 7.8, 7, 1],
    ]
  )
  // What would raise the rate most comes first, with the places to read.
  assert.deepEqual(
    rated.they_do_better.map(({ check, about, see }) => [check, about, see.length]),
    [
      ['Predicts the stock', 'advanced', 2],
      ['Repeats failed calls', 'ready', 2],
      ['Runs for years', 'mature', 1],
      ['Holds the stock', 'ready', 3],
      ['Speaks many languages', 'advanced', 1],
    ]
  )
  // The file holds what was compared, and no rate that somebody could change.
  assert.ok(!JSON.stringify(read().ratings).includes('score'))
  await assert.rejects(me.call('rate', { ...cart, title: 'Other', score: 10 }), /Unknown: score/)
  const all_yes = { ...cart, title: 'Stock', checks: checks.map((c) => ({ ...c, own: yes })) }
  const perfect = await me.call('rate', all_yes)
  assert.deepEqual(perfect.rated.score, { rate: 10, ready: 10, mature: 10, advanced: 10 })
  // Somebody without a flaw gets a second look, and so does an aspect of this project.
  assert.match(perfect.look_again, /Nothing is missing in this project\. Look once more/)
  const ready = checks.map((c) => (c.about === 'ready' ? { ...c, own: yes } : c))
  const almost = await me.call('rate', {
    id: perfect.rated.id,
    checks: checks.map((c) => ({ text: c.text, own: c.own })),
  })
  assert.equal(almost.look_again, undefined)
  assert.match(
    (await me.call('rate', { id: almost.rated.id, checks: ready })).look_again,
    /this project about ready\. Look/
  )
  await me.call('rate', { id: almost.rated.id, checks: all_yes.checks })
  const all_no = { ...cart, title: 'Returns', checks: checks.map((c) => ({ ...c, own: no })) }
  await me.call('rate', all_no)
  // The weakest part comes first.
  const list = await me.call('rate')
  assert.deepEqual([list.overall.rate, list.ratings.map(({ score }) => score.rate)], [5.6, [1, 5.9, 10]])
  // All parts use the same three repositories. One at another version is another one.
  assert.equal(read().references.length, 3)
  const old = JSON.parse(JSON.stringify(cart).replaceAll('/v1/', '/v0/').replace('"v1"', '"v0"'))
  await me.call('rate', { ...old, title: 'Coupons' })
  assert.deepEqual(
    read().references.map(({ version }) => version),
    ['v1', 'v2', 'v3', 'v0']
  )
})

test('a comparison without proof, or in favor of somebody, gets no rate', async (t) => {
  const { me, read } = await setup(t)
  await me.call('project_start')
  const refused = async (change, reason) => {
    await assert.rejects(me.call('rate', { ...cart, ...change }), reason)
    assert.equal(read().ratings, undefined)
    assert.equal(read().references, undefined)
  }
  const [first, ...others] = checks
  const two = repositories.slice(1)
  const one = (change) => ({ references: [{ ...repositories[0], ...change }, ...two] })
  const linked = (does, link) => ({
    checks: [{ ...first, best: [{ does, link }, ...first.best.slice(1)] }, ...others],
  })
  await refused({ references: two }, /one answer for each of the 2 references/)
  const fewer = checks.map((c) => ({ ...c, best: c.best.slice(1) }))
  await refused(
    { references: two, uses: uses.slice(1), checks: fewer },
    /exactly 3 different repositories, but has 2/
  )
  // One repository at two versions is still one.
  const twice = [repositories[0], { ...repositories[0], version: 'v9' }, repositories[2]]
  await refused({ references: twice }, /exactly 3 different repositories, but has 2/)
  await refused(one({ text: undefined }), /why "alpha" is comparable/)
  await refused(one({ version: undefined }), /tag or commit/)
  await refused(one({ link: 'http://git.example/alpha/shop' }), /https/)
  await refused({ technology: undefined }, /Say in technology/)
  await refused({ uses: undefined }, /Say in uses what "alpha" builds this part with/)
  await refused({ uses: [{ technology: 'Rust' }, ...uses.slice(1)] }, /uses: the link for "alpha"/)
  await refused({ checks: others }, /at least 3 checks about ready, but has 2/)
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
    await refused({ checks: [{ ...first, own, note: undefined }, ...others] }, /where you looked in this project/)
  const empty = checks.map((c) => (c.about === 'mature' ? { ...c, best: best(no, no, no) } : c))
  await refused({ checks: empty }, /None of the checks about mature/)
  // Checks that only one of the four passes say more about the one who chose them.
  const only = (own, ...does) =>
    checks.map((c, i) => (i % 3 < 2 && i < 8 ? check(c.about, c.text, own, ...does) : c))
  await refused({ checks: only(no, no, no, yes) }, /It favors "gamma": [67] of 9 checks.*at most 3/)
  await refused({ checks: only(yes, no, no, no) }, /It favors this project: 6 of 9 checks/)
  await refused({ checks: [{ ...first, own: 'very' }, ...others] }, /"own": yes\|partly\|no/)
  await refused({ checks: [{ ...first, about: 'pretty' }, ...others] }, /"about": ready\|mature\|advanced/)
  await assert.rejects(me.save('ratings', { title: 'Perfect' }), /Use rate/)
  await assert.rejects(me.save('references', { title: 'Perfect' }), /Use rate/)
  const { tools } = await me.ask('tools/list')
  assert.match(
    tools.find(({ name }) => name === 'rate').description,
    /Be honest.*favor none of them, also not this/
  )
  await me.call('rate', { ...cart, ...linked(yes, 'https://git.example/alpha/shop/tree/v1') })
})

test('every part has its own three repositories, and there can be hundreds', async (t) => {
  const { me, read } = await setup(t)
  const parts = 105
  const named = (part) => (word) => word.replaceAll('/shop', '/part' + part)
  for (let part = 0; part < parts; part++) {
    const own = JSON.parse(named(part)(JSON.stringify(cart)))
    await me.call('rate', { ...own, title: 'Part ' + part, nodes: ['src/' + part] })
  }
  assert.equal(read().references.length, 3 * parts)
  const list = await me.call('rate')
  assert.deepEqual([list.repositories, list.ratings.length, list.more], [315, 100, 5])
  assert.ok(JSON.stringify(list).length < 24000)
  // At the start an agent hears about the weakest, and with a task about its own part only.
  const start = await me.call('project_start')
  assert.deepEqual([start.ratings.length, start.omitted.ratings], [5, 100])
  await me.save('tasks', { title: 'Retry', nodes: ['src/7'] })
  const { ratings } = await me.call('task_claim')
  assert.deepEqual([ratings.length, ratings[0].best[0].link], [1, 'https://git.example/alpha/part7'])
})

test('an update changes only the checks that it names', async (t) => {
  const { me, read, file, store } = await setup(t)
  const you = await agent(t, file, 'you')
  await me.call('rate', cart)
  await assert.rejects(me.call('rate', cart), /rating1 rates "Cart" already/)
  await you.call('rate', { id: 'rating1' })
  const better = { text: 'Repeats failed calls', own: 'yes', note: 'Since today' }
  const { rated } = await me.call('rate', { id: 'rating1', checks: [better] })
  assert.deepEqual([rated.score.ready, rated.score.mature], [8.3, 8])
  assert.equal(read().ratings[0].checks.length, 9)
  assert.deepEqual(read().ratings[0].technology, 'TypeScript')
  await assert.rejects(you.call('rate', { id: 'rating1', checks: [better] }), /Somebody else changed/)
  await assert.rejects(me.call('rate', { id: 'rating7', text: 'x' }), /ratings has no "rating7"/)
  // Another repository needs answers of its own, and the one that nobody names any more goes away.
  const delta = { ...repositories[2], title: 'delta', link: 'https://git.example/delta', version: 'abc123' }
  const references = [{ id: 'reference1' }, { id: 'reference2' }, delta]
  await assert.rejects(me.call('rate', { id: 'rating1', references }), /says nothing about "delta"/)
  const link = 'https://git.example/delta/src/a.ts?id=abc123'
  const again = checks.map((c) => ({ ...c, best: [...c.best.slice(0, 2), { does: 'yes', link }] }))
  await assert.rejects(me.call('rate', { id: 'rating1', references, checks: again }), /what "delta" builds/)
  const built = [...uses.slice(0, 2), { technology: 'Zig', link }]
  await me.call('rate', { id: 'rating1', references, uses: built, checks: again })
  assert.equal((await me.call('rate', { id: 'rating1' })).best[2].technology, 'Zig')
  assert.deepEqual(
    read().references.map(({ title }) => title),
    ['alpha', 'beta', 'delta']
  )
  // A rate that somebody improves by hand does not count, and neither does one with a changed repository.
  const swapped = read()
  swapped.references[0].stars = 9e6
  const other = from(swapped)
  assert.match(doubtsAbout(other, other.get('ratings', 'rating1'))[0], /changed "alpha" by hand/)
  const data = read()
  data.ratings[0].checks.forEach((c) => (c.own = 'yes'))
  const project = from(data)
  assert.match(doubtsAbout(project, project.get('ratings', 'rating1'))[0], /by hand/)
  assert.equal(rateOf(project, project.get('ratings', 'rating1')).score, undefined)
  assert.deepEqual(overall(project), { rated: 0 })
  assert.ok(overall(store.read()).rated)
  const saved = read()
  writeFileSync(file, JSON.stringify(data))
  const { gaps } = await me.call('project_check')
  assert.ok(gaps.some(({ section, text }) => section === 'ratings' && /Does not count: .*by hand/.test(text)))
  writeFileSync(file, JSON.stringify(saved))
  await me.call('project_remove', { part: 'ratings', id: 'rating1' })
  assert.deepEqual(read().references, [])
})

test('somebody who comes back hears about a new rating, and not about each of its repositories', async (t) => {
  const { me, file } = await setup(t)
  const you = await agent(t, file, 'you')
  await you.call('project_start')
  await you.call('project_end', { summary: 'Waits.' })
  await you.end()
  await me.call('rate', cart)
  const { news } = await (await agent(t, file, 'you')).call('project_start')
  assert.deepEqual(
    news.map(({ part, title }) => [part, title]),
    [['ratings', 'Cart']]
  )
})

test('work on a rated part is compared while it is done', async (t) => {
  const { me } = await setup(t)
  await me.call('rate', cart)
  const evidence = [{ title: 'npm test', kind: 'test', result: 'passed' }]
  for (const title of ['Retry', 'Translate', 'Ship it'])
    await me.save('tasks', { title, nodes: [title === 'Ship it' ? 'shop/post.ts' : 'shop/cart.ts::total'] })
  const claimed = await me.call('task_claim', { id: 'task1' })
  assert.match(claimed.next, /write your own code, compare it/)
  const [lesson] = claimed.ratings
  assert.deepEqual([lesson.score.rate, lesson.they_do_better[0].see], [5.9, [at(0), at(1)]])
  assert.deepEqual(
    lesson.best.map(({ technology }) => technology),
    ['Rust', 'Go', 'PHP']
  )
  const own = { text: 'Repeats failed calls', own: 'yes', note: 'retry() in cart.ts' }
  await me.call('rate', { id: 'rating1', checks: [own] })
  const first = await me.call('task_report', { id: 'task1', status: 'done', evidence })
  assert.equal(first.compare, undefined)
  // Without a new comparison everybody sees that the rate is old.
  await me.call('task_claim', { id: 'task2' })
  const second = await me.call('task_report', { id: 'task2', status: 'done', evidence })
  assert.match(second.compare, /rating1 "Cart".*rate/)
  const { gaps } = await me.call('project_check')
  assert.ok(
    gaps.some(({ section, text }) => section === 'ratings' && /task2 "Translate" changed it since/.test(text))
  )
  assert.match((await me.call('project_start')).ratings[0].out_of_date, /task2/)
  await me.call('rate', { id: 'rating1', text: 'Still the same' })
  assert.equal((await me.call('rate', { id: 'rating1' })).out_of_date, undefined)
  // Other work hears nothing about it.
  const other = await me.call('task_claim', { id: 'task3' })
  assert.deepEqual([other.ratings, /rate/.test(other.next)], [undefined, false])
  const third = await me.call('task_report', { id: 'task3', status: 'done', evidence })
  assert.equal(third.compare, undefined)
  assert.equal((await me.call('rate', { id: 'rating1' })).out_of_date, undefined)
})

test('a symbol that shows something has to be on the map', async (t) => {
  const { me, file } = await setup(t)
  const source = file.replace('.project.json', '.json')
  const nodes = [{ id: 'shop/cart.ts::total', label: 'total()', type: 'function' }]
  writeFileSync(source, JSON.stringify({ version: 1, project: 'shop', nodes, edges: [] }))
  const packed = spawnSync('target/debug/cfn-pack', [source, file.replace('.project.json', '.cfn')])
  assert.equal(packed.status, 0, String(packed.stderr))
  const showing = (at) => ({ ...cart, checks: [{ ...checks[0], note: undefined, at }, ...checks.slice(1)] })
  await assert.rejects(me.call('rate', showing('shop/cart.ts::sum')), /The map has no "shop\/cart.ts::sum"/)
  assert.equal((await me.call('rate', showing('shop/cart.ts::total'))).rated.score.rate, 5.9)
})
