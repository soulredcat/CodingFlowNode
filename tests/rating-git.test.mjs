import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, utimesSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { from } from '../desktop/bridge/project/schema.mjs'
import { sealOf } from '../desktop/bridge/project/seal.mjs'
import { progressOf } from '../desktop/bridge/ratings/progress.mjs'
import { Revisions, changes } from '../desktop/bridge/ratings/revision.mjs'
import { agent, folder, repository } from './agent.mjs'
import { answers, compare, confirm, plan, result, shop } from './rating.mjs'

const again = answers.map(({ text, own, note }) => ({ text, own, note }))
const revisionOf = (read) => read().ratings[0].revision

test('the repository stays as it is, and its settings start no program', async (t) => {
  const { me, folder } = await shop(t)
  const [marker, hook] = [join(folder, 'started'), join(folder, 'monitor.sh')]
  writeFileSync(hook, `#!/bin/sh\ntouch '${marker}'\n`, { mode: 0o755 })
  execFileSync('git', ['config', 'core.fsmonitor', hook], { cwd: folder })
  await me.call('rate', plan)
  // Git would note the new date of this file in its index, which is not ours.
  utimesSync(join(folder, 'shop/cart.ts'), 1e9, 1e9)
  const index = readFileSync(join(folder, '.git/index'))
  await me.call('rate', { id: 'rating1', ...result })
  await me.call('project_start')
  assert.ok(index.equals(readFileSync(join(folder, '.git/index'))))
  assert.equal(existsSync(marker), false)
})

test('a map may name files from the folder of its app', async (t) => {
  const top = folder(t)
  repository(top)({ 'apps/shop/cart.ts': 'let total = 0\n', 'cart.py': 'total = 0\n' })
  mkdirSync(join(top, 'apps/shop/plan'))
  const file = join(top, 'apps/shop/shop.project.json')
  const me = await agent(t, file, 'me')
  await compare(me, { nodes: ['cart.ts'] })
  const read = () => JSON.parse(readFileSync(file, 'utf8'))
  assert.deepEqual(read().ratings[0].files, ['apps/shop/cart.ts'])
})

test('only a change of the part itself moves its rate', async (t) => {
  const part = ['shop/cart.ts', 'api']
  const moves = (...files) => changes(files, part)
  assert.deepEqual([moves('shop/cart.ts'), moves('api/a/b.ts')], [true, true])
  assert.deepEqual([moves('shop/cart.tsx'), moves('api.md'), moves('shop')], [false, false, false])
  const { me, read, file, commit, first } = await shop(t)
  await compare(me)
  // The commit that changed it is named, and not the newest one.
  const second = commit({ 'shop/cart.ts': 'let total = 2\n' })
  const third = commit({ 'shop/post.ts': 'send(3)\n' })
  const you = await agent(t, file, 'you')
  await you.call('project_start')
  assert.equal(read().ratings[0].moved_to, second)
  // That is written down once, so that nobody has to read the rating again.
  const revision = revisionOf(read)
  commit({ 'shop/cart.ts': 'let total = 4\n' })
  await me.call('project_start')
  assert.deepEqual([revisionOf(read), read().ratings[0].moved_to], [revision, second])
  // From a commit that is gone, only the newest one is known to be different.
  const look = (id, files) => {
    const rating = { id: 'rating1', commit: id, files }
    return new Revisions([file.replace(/\/[^/]*$/, '')]).look({ list: () => [rating] }).moved
  }
  assert.deepEqual(look(third, ['shop/post.ts']), [])
  assert.equal(look(first, ['shop/post.ts'])[0].moved_to, third)
})

test('a merge that brings an older change is the commit that moves a rate', async (t) => {
  const { me, read, folder, commit, first } = await shop(t)
  const env = { ...process.env, GIT_COMMITTER_DATE: '2020-01-01T10:00:00Z' }
  const who = ['-c', 'user.name=Test', '-c', 'user.email=test@example.org']
  const git = (...args) => execFileSync('git', [...who, ...args], { cwd: folder, env, stdio: 'pipe' })
  git('branch', 'side', first)
  const main = commit({ 'shop/post.ts': 'send(2)\n' })
  await compare(me)
  assert.equal(read().ratings[0].commit, main)
  git('checkout', '-q', 'side')
  writeFileSync(join(folder, 'shop/cart.ts'), 'let total = 2\n')
  git('commit', '-qam', 'Older change')
  git('checkout', '-q', '-')
  git('merge', '-q', '--no-ff', '-m', 'Merge', 'side')
  const merged = String(git('rev-parse', 'HEAD')).trim()
  await me.call('project_start')
  assert.equal(read().ratings[0].moved_to, merged)
})

test('a part can be rated at a commit that changed something else', async (t) => {
  const { me, read, file, commit, first } = await shop(t)
  const you = await agent(t, file, 'you')
  const second = commit({ 'readme.txt': 'Hello' })
  await compare(me)
  await confirm(you, 'rating1')
  const rows = (data) => {
    const project = from(data)
    return progressOf(project, project.get('ratings', 'rating1')).map(({ commit, at, title, round }) => [
      commit,
      title,
      !!at,
      round?.rate,
    ])
  }
  const known = [
    [second, 'Change', true, 5.9],
    [first, 'Change', true, undefined],
  ]
  assert.deepEqual(rows(read()), known)
  // The order comes from the dates, whatever the order in the file is.
  const turned = read()
  turned.commits = turned.commits.toReversed().map((entry) => {
    const dated = { ...entry, committed_at: `2026-05-0${entry.id === first ? 1 : 2}T10:00:00Z` }
    return { ...dated, seal: sealOf('commits', dated) }
  })
  assert.deepEqual(rows(turned), known)
  // A result stays when its commit is not on the list, as in another copy of the repository.
  const other = read()
  other.commits = other.commits.filter(({ id }) => id !== second)
  assert.deepEqual(rows(other), [[second, undefined, true, 5.9], known[1]])
})

test('commits name every rated part, and a long history is shown in short', async (t) => {
  const { me, read, commit } = await shop(t)
  await compare(me)
  const parts = () => read().commits.map(({ parts }) => parts.join())
  assert.deepEqual(parts(), ['rating1'])
  await compare(me, { title: 'Shop', nodes: ['shop'] })
  assert.deepEqual(parts(), ['rating1,rating2'])
  for (let number = 0; number < 22; number++) commit({ 'shop/cart.ts': `let total = ${number + 2}\n` })
  await me.call('rate', { id: 'rating1', answers: again })
  const { history, older } = await me.call('rate', { id: 'rating1' })
  assert.deepEqual([history.length, older, history[0].rate, history[1].rate], [20, 3, 5.9, null])
})
