import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { createInterface } from 'node:readline'
import place from './place.cjs'
/** @typedef {import('./architecture.mjs').Checked} Checked */

// The program that reads maps lies beside these tools, or where a build of the repository leaves it.
const reader = () =>
  ['../cfn-pack', '../../../target/release/cfn-pack']
    .map((path) => join(import.meta.dirname, path))
    .find((path) => existsSync(path))

const TIME = 30000

// The newest map that belongs to a project file.
function mapOf(path) {
  const found = ['.cfn', '.json', '.scip'].flatMap((ending) => {
    const file = place.baseOf(path) + ending
    const stat = statSync(file, { throwIfNoEntry: false })
    return stat?.isFile() ? { file, time: stat.mtimeMs, size: stat.size } : []
  })
  return found.sort((a, b) => b.time - a.time)[0]
}

// Run the reader until its work is done. It gets one question after another, and each answer is one line.
function run(program, args, queries, signal) {
  return new Promise((ok, fail) => {
    const child = spawn(program, args, { stdio: ['pipe', 'pipe', 'ignore'], signal })
    const answers = []
    const ask = () => {
      const query = queries?.[answers.length]
      if (query) child.stdin.write(JSON.stringify({ seq: answers.length + 1, query }) + '\n')
      else child.kill()
    }
    child.on('error', fail)
    child.stdin.on('error', () => {})
    child.on('close', (code) => {
      if (queries ? answers.length === queries.length : code === 0) ok(answers)
      else fail(Error('The map could not be read.'))
    })
    if (!queries) return child.stdout.resume()
    createInterface({ input: child.stdout }).on('line', (line) => {
      const answer = JSON.parse(line)
      if (answer.seq) answers.push(answer)
      if (answer.seq || answer.meta) ask()
    })
  })
}

async function look({ file }, bounds) {
  const program = reader()
  if (!program) throw Error('The program cfn-pack is missing beside cfn-mcp.')
  const signal = AbortSignal.timeout(TIME)
  const folder = mkdtempSync(join(tmpdir(), 'cfn-map-'))
  try {
    const packed = file.toLowerCase().endsWith('.cfn') ? file : join(folder, 'map.cfn')
    if (packed !== file) await run(program, [file, packed], undefined, signal)
    const queries = bounds.map(({ from, to }) => ({ op: 'crossing', id: from, target: to, planned: true }))
    return await run(program, ['read', packed], queries, signal)
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
}

// One map is only read again when it, or the boundaries, have changed.
let last = { key: '', checked: /** @type {Checked | undefined} */ (undefined) }

// Look for links that cross the boundaries of a project, in the map beside its file.
/** @param {string} path @param {import('./schema.mjs').Project} project @returns {Promise<Checked>} */
export async function crossings(path, project) {
  const bounds = project.list('architecture').filter(({ from, to }) => from && to)
  /** @type {Checked} */
  const checked = { map: '', time: 0, why: '', found: new Map() }
  if (!bounds.length) return checked
  const map = mapOf(path)
  if (!map) return { ...checked, why: 'There is no map beside the project file.' }
  Object.assign(checked, { map: basename(map.file), time: map.time })
  const key = JSON.stringify([map, bounds.map(({ id, from, to }) => [id, from, to])])
  if (last.key === key && last.checked) return last.checked
  try {
    const answers = await look(map, bounds)
    bounds.forEach(({ id }, at) => {
      const { result, error = '' } = answers[at]
      const links = result?.edges ?? []
      const missing = error.startsWith('Symbol unavailable')
      const state = missing ? 'missing' : links.length ? 'broken' : error || result.partial ? 'unknown' : 'kept'
      checked.found.set(id, { state, links, partial: !!result?.partial })
    })
    last = { key, checked }
    return checked
  } catch (error) {
    const late = ['AbortError', 'TimeoutError'].includes(error.name)
    return { ...checked, why: late ? 'Reading the map took too long.' : error.message }
  }
}
