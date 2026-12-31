import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'

const placeholder = '__THIRD_PARTY_NOTICES__'
const mit = `Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
documentation files (the "Software"), to deal in the Software without restriction, including without limitation the
rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit
persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the
Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE
WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR
OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.`

// Read the license file of a package. Where there is a choice, the MIT license applies.
function component(folder, { name, version, license, main }) {
  const files = readdirSync(folder).filter((file) => /^(licen[cs]e|copying)/i.test(file))
  const chosen =
    files.find((file) => /mit/i.test(file)) ?? files.find((file) => /^licen[cs]e(\.\w+)?$/i.test(file))
  // Some packages only name their owner at the top of the code.
  const owner =
    !chosen && license === 'MIT' && main && /Copyright \(c\) .+/.exec(readFileSync(join(folder, main), 'utf8'))
  if (!license || (!chosen && !owner))
    throw Error(`No license found for ${name}. Add it before publishing a build.`)
  const free = /\bMIT\b/.test(license) && !/ AND /.test(license)
  const text = chosen
    ? readFileSync(join(folder, chosen), 'utf8').replace(/\r/g, '').trim()
    : owner[0] + '\n\n' + mit
  return { name: `${name} ${version}`, license: free ? 'MIT' : license, text }
}

// Packages with at least one file in the finished interface.
function bundled(modules) {
  const folders = new Set()
  for (const id of modules) {
    const [, folder] = /^\0?(.*\/node_modules\/(?:@[^/]+\/)?[^/]+)\//.exec(id.replaceAll('\\', '/')) ?? []
    if (folder) folders.add(folder)
  }
  return [...folders].map((folder) => component(folder, JSON.parse(readFileSync(join(folder, 'package.json')))))
}

// Crates that end up in the native reader, without the ones that only run while it is built.
function crates() {
  const run = (program, ...options) => execFileSync(program, options, { encoding: 'utf8', maxBuffer: 1 << 26 })
  const [, host] = /^host: (.+)$/m.exec(run('rustc', '-vV'))
  const output = run('cargo', 'metadata', '--format-version', '1', '--locked', '--filter-platform', host)
  const { packages, resolve, workspace_members: own } = JSON.parse(output)
  const known = new Map(packages.map((item) => [item.id, item]))
  const links = new Map(resolve.nodes.map((node) => [node.id, node.deps]))
  const found = new Set(own)
  for (const id of found)
    for (const { pkg, dep_kinds: kinds } of links.get(id)) {
      const macro = known.get(pkg).targets.some(({ kind }) => kind.includes('proc-macro'))
      if (!macro && kinds.some(({ kind }) => !kind)) found.add(pkg)
    }
  return [...found]
    .filter((id) => !own.includes(id))
    .map((id) => component(dirname(known.get(id).manifest_path), known.get(id)))
}

function collect(modules) {
  const rust = 'Copyright (c) The Rust Project Contributors\n\n' + mit
  const all = [
    ...bundled(modules),
    ...crates(),
    { name: 'Rust standard library', license: 'MIT', text: rust },
    {
      name: 'SQLite',
      license: 'Public domain',
      text: 'The authors of SQLite dedicated its code to the public domain.',
    },
  ]
  // Many packages share the same text, so it is only printed once.
  const groups = new Map()
  for (const { name, license, text } of all.sort((a, b) => a.name.localeCompare(b.name))) {
    const key = text.replace(/\s+/g, ' ')
    if (!groups.has(key)) groups.set(key, { names: [], license, text })
    groups.get(key).names.push(name)
  }
  return [...groups.values()]
}

// Add the licenses of everything that ships with the app, as a text file and for the dialog inside the app.
export const notices = () => ({
  name: 'third-party-notices',
  apply: 'build',
  generateBundle(_, bundle) {
    const list = collect(this.getModuleIds())
    const intro = 'CodingFlowNode includes these components. Electron and Chromium come with their own files.'
    const text = list.map((item) => `${item.names.join(', ')}\nLicense: ${item.license}\n\n${item.text}`)
    const line = '\n\n' + '-'.repeat(80) + '\n\n'
    this.emitFile({ type: 'asset', fileName: 'licenses.txt', source: [intro, ...text].join(line) + '\n' })
    const chunk = Object.values(bundle).find((item) => item.type === 'chunk' && item.code.includes(placeholder))
    if (!chunk) throw Error('The license dialog is missing.')
    const quoted = new RegExp('(["\'`])' + placeholder + '\\1')
    chunk.code = chunk.code.replace(quoted, () => JSON.stringify(JSON.stringify(list)))
  },
})
