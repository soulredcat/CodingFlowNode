import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'

function check(dir) {
  const directories = [dir]
  while (directories.length) {
    const current = directories.pop()
    for (const item of readdirSync(current, { withFileTypes: true })) {
      const path = join(current, item.name)
      if (item.isDirectory()) directories.push(path)
      else {
        assert.ok(!item.isSymbolicLink(), 'Unsupported source symlink')
        if (!/\.(?:ts|tsx|mjs|cjs|rs|css|html)$/.test(path)) continue
        const count = readFileSync(path, 'utf8').trimEnd().split(/\r?\n/).length
        assert.ok(count <= 400, path + ' has ' + count + ' lines. Split it by responsibility.')
      }
    }
  }
}
for (const folder of ['native', 'web', 'desktop', 'tests']) check(folder)
const staged = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean)
const allowed =
  /^(?:\.gitignore|README\.md|LICENSE|wiki\/[\w-]+\.md|wiki\/images\/[\w-]+\.png|\.github\/workflows\/(?:check|release)\.yml|Cargo\.(?:toml|lock)|rustfmt\.toml|(?:package(?:-lock)?|tsconfig)\.json|(?:vite|playwright)\.config\.ts|native\/Cargo\.toml|native\/(?:src|tests)\/[\w./-]+\.rs|web\/[\w./-]+\.(?:tsx?|css|html)|desktop\/[\w./-]+\.[cm]js|tests\/[\w./-]+\.(?:mjs|ts))$/
for (const path of staged) {
  assert.ok(allowed.test(path), 'Unapproved repository entry')
  assert.ok(statSync(path).isFile(), 'Regular files only')
  const file = execFileSync('git', ['show', ':' + path], { encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 })
  assert.ok(
    !/(?:-----BEGIN [A-Z ]*PRIVATE KEY-----|gh[pousr]_[\w]{24,}|github_pat_[\w]{36,}|\/home\/[^/\s]+\/|\/run\/media\/[^/\s]+\/|^#\s+Masterplan)/m.test(
      file
    ),
    'Potential sensitive material'
  )
}
console.log('Source limits and repository boundaries passed.')
