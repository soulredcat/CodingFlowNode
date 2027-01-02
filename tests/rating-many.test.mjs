import assert from 'node:assert/strict'
import test from 'node:test'
import { plan, result, shop } from './rating.mjs'

// This one takes a while, so it has a file of its own and runs beside the others.
test('every part has its own three repositories, and there can be hundreds', async (t) => {
  const { me, read } = await shop(t)
  const parts = 105
  for (let part = 0; part < parts; part++) {
    const named = (data) => JSON.parse(JSON.stringify(data).replaceAll('/shop', '/part' + part))
    const own = { ...named(plan), title: 'Part ' + part, nodes: [part === 7 ? 'shop/post.ts' : 'shop/cart.ts'] }
    await me.call('rate', { id: (await me.call('rate', own)).planned, ...named(result) })
  }
  assert.equal(read().references.length, 3 * parts)
  const list = await me.call('rate')
  assert.deepEqual([list.repositories, list.ratings.length, list.more, list.counts.unreviewed], [315, 100, 5, 105])
  assert.ok(JSON.stringify(list).length < 24000)
  // At the start an agent hears about the weakest, and with a task about its own part only.
  const start = await me.call('project_start')
  assert.deepEqual([start.ratings.length, start.omitted.ratings], [5, 100])
  await me.save('tasks', { title: 'Retry', nodes: ['shop/post.ts'] })
  const { ratings } = await me.call('task_claim')
  assert.deepEqual([ratings.length, ratings[0].best[0].link], [1, 'https://git.example/alpha/part7'])
})
