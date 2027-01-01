import { readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, matchesGlob } from 'node:path'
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

// Whatever the desktop app loads has to be in its package. From the source folder a missing file goes unnoticed.
const { main, build } = JSON.parse(readFileSync('package.json', 'utf8'))
function needs(first) {
  const loaded = [first]
  for (const path of loaded) {
    const code = readFileSync(path, 'utf8')
    for (const [, name] of code.matchAll(/(?:require\(|import\(|from )'(\.[^']+)'/g)) {
      const found = join(dirname(path), name)
      if (!loaded.includes(found)) loaded.push(found)
    }
  }
  return loaded
}
const beside = build.extraResources
for (const path of needs(main)) {
  assert.ok(
    build.files.some((pattern) => matchesGlob(path, pattern)),
    path + ' is missing in the package'
  )
  // The packager drops a file from the app when it is also copied beside it, unless a whole folder is copied.
  assert.ok(!beside.some(({ from }) => from === path), path + ' would be dropped from the app')
}
assert.ok(!beside.some(({ filter }) => filter), 'Files that a filter names would be dropped from the app')
// The client for agents runs outside the app, with its own copies.
for (const path of needs('desktop/bridge/client.cjs').slice(1))
  assert.ok(
    beside.some(({ from }) => path.startsWith(from + '/')),
    path + ' is missing beside cfn-mcp'
  )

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
