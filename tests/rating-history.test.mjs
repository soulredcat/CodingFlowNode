import { test } from 'node:test'
import assert from 'node:assert/strict'
import { from } from '../desktop/bridge/project/schema.mjs'
import { commitsOf, progressOf } from '../desktop/bridge/ratings/progress.mjs'
import { KEEP } from '../desktop/bridge/ratings/revision.mjs'
import { agent } from './agent.mjs'
import { answers, at, best, compare, confirm, no, partly, plan, result, shop, yes } from './rating.mjs'

const rowsOf = (read, id = 'rating1') => {
  const project = from(read())
  return progressOf(project, project.get('ratings', id))
}
const shown = (rows) => rows.map(({ commit, round, change }) => [commit, round?.rate, change?.kind])
// The answers about this project, with some of them changed.
const own = (changed = {}) => answers.map(({ text, own, note }) => ({ text, own: changed[text] ?? own, note }))

test('each commit shows whether a part became better, stayed the same or became worse', async (t) => {
  const { me, read, file, commit, first } = await shop(t)
  const you = await agent(t, file, 'you')
  const edit = (number) => commit({ 'shop/cart.ts': `let total = ${number}\n` })
  const second = edit(2)
  await compare(me)
  // A result that nobody checked says nothing yet.
  assert.deepEqual(shown(rowsOf(read)), [
    [second, 5.9, 'unreviewed'],
    [first, undefined, undefined],
  ])
  assert.deepEqual((await confirm(you, 'rating1')).change, { kind: 'first' })
  const again = async (changed) => {
    await me.call('rate', { id: 'rating1' })
    await me.call('rate', { id: 'rating1', answers: own(changed) })
    const others = Object.fromEntries(Object.entries(changed).map(([text, own]) => [text, { own }]))
    return confirm(you, 'rating1', { others })
  }
  const better = { 'Repeats failed calls': yes, 'Holds the stock': no }
  const third = edit(3)
  assert.deepEqual((await again(better)).change, {
    kind: 'improvement',
    by: 0.2,
    since: second,
    better: ['Repeats failed calls'],
    worse: ['Holds the stock'],
  })
  const { gaps: none } = await you.call('project_check')
  assert.ok(!none.some(({ section }) => section === 'ratings'))
  const fourth = edit(4)
  const same = await again(better)
  assert.deepEqual([same.change.kind, same.change.by, same.change.since], ['stagnation', 0, third])
  // Nobody rated this one. The next result is compared with the last real one, and not with a guess.
  const fifth = edit(5)
  await me.call('project_start')
  const sixth = edit(6)
  const worse = { ...better, 'Counts in cents': no }
  assert.deepEqual((await again(worse)).change, {
    kind: 'regression',
    by: -1.2,
    since: fourth,
    better: [],
    worse: ['Counts in cents'],
  })
  assert.deepEqual(shown(rowsOf(read)), [
    [sixth, 4.9, 'regression'],
    [fifth, undefined, undefined],
    [fourth, 6.1, 'stagnation'],
    [third, 6.1, 'improvement'],
    [second, 5.9, 'first'],
    [first, undefined, undefined],
  ])
  // Agents hear about it until somebody repairs it.
  const { gaps } = await you.call('project_check')
  const lost = `Regression: commit ${sixth.slice(0, 7)} took 1.2 from its rate: "Counts in cents"`
  assert.ok(gaps.some(({ section, text }) => section === 'ratings' && text === lost))
  const { history } = await me.call('rate', { id: 'rating1' })
  assert.deepEqual([history.length, history[1].rate, history[1].title], [6, null, 'Change'])
  // Another answer about a repository moves the rate without any work here, so these do not compare.
  const text = 'Speaks many languages'
  await me.call('rate', { id: 'rating1', answers: [{ text, best: best(no, no, partly) }] })
  // The reviewer said something else before, so it has to look again.
  const agreed = await you.call('rate_review', { id: 'rating1', answers: [{ text, best: [no, no, partly] }] })
  assert.deepEqual([agreed.state, agreed.change.kind, agreed.change.by], ['active', 'different', undefined])
  const [last] = rowsOf(read)
  assert.deepEqual([last.commit, last.corrected], [sixth, 1])
  // The criteria of older results may have been others, so only their direction is left.
  const before = rowsOf(read).find(({ commit }) => commit === third).change
  assert.deepEqual([before.kind, before.by, before.better], ['improvement', 0.2, undefined])
})

test('the plan lists every commit, and only those with a real result have rates', async (t) => {
  const { me, read, file, commit, first } = await shop(t)
  const you = await agent(t, file, 'you')
  await me.call('project_start')
  assert.equal(read().commits, undefined)
  await compare(me)
  await compare(
    me,
    { title: 'Post', nodes: ['shop/post.ts'] },
    {
      answers: own()
        .map((a, i) => ({ ...a, ...answers[i], own: yes }))
        .map((a, i) => (i < 9 ? a : answers[i])),
    }
  )
  await confirm(you, 'rating1')
  const second = commit({ 'shop/post.ts': 'send(2)\n' })
  const third = commit({ 'readme.txt': 'Hello' })
  await me.call('project_start')
  const project = from(read())
  const rows = commitsOf(project, project.list('ratings'))
  assert.deepEqual(
    rows.map(({ commit, score, rated, parts }) => [
      commit,
      score?.rate,
      rated,
      parts.map(({ rating }) => rating.id),
    ]),
    [
      [third, undefined, 0, []],
      [second, undefined, 0, ['rating2']],
      // Nobody checked the second part, so only the first one counts here.
      [first, 5.9, 1, ['rating1', 'rating2']],
    ]
  )
  await assert.rejects(me.save('commits', { title: 'Perfect' }), /Nobody writes them down/)
  await assert.rejects(me.call('project_remove', { part: 'commits', id: second }), /Commits stay/)
  // Finished work shows its commit at once.
  const fourth = commit({ 'shop/cart.ts': 'let total = 4\n' })
  await me.save('tasks', { title: 'Count', nodes: ['shop/cart.ts'] })
  await me.call('task_claim', { id: 'task1' })
  const evidence = [{ title: 'npm test', kind: 'test', result: 'passed' }]
  await me.call('task_report', { id: 'task1', status: 'done', evidence })
  assert.deepEqual(read().commits.at(-1).parts, ['rating1'])
  assert.deepEqual([read().commits.at(-1).id, read().ratings[0].moved_to], [fourth, fourth])
  // Old commits leave, but never one that somebody rated.
  const data = read()
  const old = Array.from({ length: KEEP + 20 }, (_, day) => ({
    id: String(day).padStart(40, '0'),
    title: 'Old',
    committed_at: new Date(Date.parse('2020-01-01') + day * 864e5).toISOString(),
  }))
  data.commits.unshift(...old)
  const { writeFileSync } = await import('node:fs')
  writeFileSync(file, JSON.stringify(data))
  await me.call('project_start')
  const left = read().commits
  assert.equal(left.length, KEEP + 1)
  assert.ok([first, second, third, fourth, old.at(-1).id].every((id) => left.some((entry) => entry.id === id)))
  assert.ok(!left.some(({ id }) => id === old[0].id))
})

test('a commit with a strange name or no name is listed as it is', async (t) => {
  const { me, read, folder } = await shop(t)
  const { execFileSync } = await import('node:child_process')
  await me.call('rate', plan)
  const git = (...args) =>
    execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.org', ...args], { cwd: folder })
  const { writeFileSync } = await import('node:fs')
  const { join } = await import('node:path')
  const name = 'shop/cart.ts'
  for (const message of ['Say "hi"\n\nAnd more', '', 'x'.repeat(400)]) {
    writeFileSync(join(folder, name), String(Math.random()))
    git('commit', '-q', '--allow-empty-message', '-am', message)
  }
  git('config', 'log.showSignature', 'true')
  git('config', 'diff.external', 'false')
  await me.call('rate', { id: 'rating1', ...result })
  const titles = read().commits.map(({ title }) => title)
  assert.deepEqual([titles.length, titles[0], titles[1]], [4, 'Change', 'Say "hi"'])
  assert.match(titles[2], /^[0-9a-f]{7}$/)
  assert.equal(titles[3].length, 200)
  assert.ok(read().commits.every(({ parts }) => parts.join() === 'rating1'))
  assert.equal(at(0), 'https://git.example/alpha/shop/blob/v1/src/a.ts')
})
