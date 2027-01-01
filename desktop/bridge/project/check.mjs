import { execFileSync, spawn } from 'node:child_process'
import { closeSync, mkdtempSync, openSync, readSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { stripVTControlCharacters } from 'node:util'
import { verdicts } from './architecture.mjs'
import { crossings } from './crossings.mjs'
import { proofFor } from './proof.mjs'
import { gatesAfter, gatesOf } from './rules.mjs'
import { nameOf } from './schema.mjs'
import { isIntact } from './seal.mjs'
import { Store, put, verify } from './store.mjs'

const KEPT = 2000

// Run a command as somebody would type it. It writes to a file, because the sandboxes of some agents keep programs
// from writing to the kind of pipe that Node offers. What arrives there goes on to the terminal, and its end is kept.
async function run(command) {
  const folder = mkdtempSync(join(tmpdir(), 'cfn-check-'))
  const file = openSync(join(folder, 'output'), 'w+', 0o600)
  const start = Date.now()
  let end = Buffer.alloc(0)
  let place = 0
  const pass = () => {
    const part = Buffer.alloc(65536)
    for (let size; (size = readSync(file, part, 0, part.length, place)); place += size) {
      process.stdout.write(Buffer.from(part.subarray(0, size)))
      end = Buffer.concat([end, part.subarray(0, size)]).subarray(-8 * KEPT)
    }
  }
  const timer = setInterval(pass, 200)
  try {
    const { code, signal } = await new Promise((ok, fail) => {
      const child = spawn(command, { shell: true, stdio: ['ignore', file, file] })
      child.on('error', fail)
      child.on('close', (code, signal) => ok({ code: code ?? 1, signal }))
    })
    pass()
    const text = stripVTControlCharacters(end.toString()).trim().slice(-KEPT)
    return { code, signal, end: text, seconds: ((Date.now() - start) / 1000).toFixed(1) }
  } finally {
    clearInterval(timer)
    closeSync(file)
    rmSync(folder, { recursive: true, force: true })
  }
}

// The commit that was checked, if the folder belongs to Git.
function commit() {
  const git = (...args) =>
    execFileSync('git', ['--no-optional-locks', ...args], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    })
  try {
    const ref = git('rev-parse', '--short=12', 'HEAD').trim()
    return { ref, changed: git('status', '--porcelain').trim() !== '' }
  } catch {
    return {}
  }
}

// What the command is about: a phase for a phase gate, and tasks for a task gate, since one run can show several.
function placeOf(project, gate, { task, phase }) {
  if (gate.applies === 'task') {
    const tasks = [...new Set((task ?? '').split(',').filter(Boolean))]
    if (!tasks.length) throw Error('Name the task with --task, or several with commas between them.')
    for (const id of tasks) {
      const entry = project.get('tasks', id)
      if (!entry) throw Error(`tasks has no "${id}".`)
      if (!gatesOf(project, entry).includes(gate)) throw Error(`Gate ${gate.id} does not apply to ${id}.`)
    }
    return { tasks }
  }
  const id = phase ?? gate.phase
  if (!project.get('roadmap', id)) throw Error('Name the phase with --phase.')
  if (!gatesAfter(project, id).includes(gate)) throw Error(`Gate ${gate.id} does not apply to ${id}.`)
  return { phase: id }
}

// Look for links across the boundaries. What nobody could check does not count as kept, so a gate or a build server can
// rely on the end of this command.
/** @param {string} path */
export async function checkArchitecture(path) {
  const store = new Store(path)
  const project = store.read()
  const checked = await crossings(store.path, project)
  const found = verdicts(project, checked)
  if (!found.length) {
    console.log('No boundary says which part must not use another one.')
    return 0
  }
  for (const { id, name, state, text } of found) console.log(`${state.padEnd(8)}${id} "${name}". ${text}.`)
  return found.every(({ state }) => state === 'kept') ? 0 : 1
}

// Run the command of a gate and write down how it ended. Nobody has to believe an agent about this.
export async function checkGate(path, id, { task, phase, as, engine }) {
  const store = new Store(path)
  const project = store.read()
  const gate = project.get('gates', id)
  if (!gate)
    throw Error(
      `gates has no "${id}". It has ${
        project
          .list('gates')
          .map(({ id }) => id)
          .join(', ') || 'none'
      }.`
    )
  if (!gate.check)
    throw Error(`Gate ${id} "${nameOf(gate)}" has no command. It needs somebody who looks at the result.`)
  if (!isIntact('gates', gate))
    throw Error(`Gate ${id} was changed by hand. The owner has to confirm it with --review first.`)
  const place = placeOf(project, gate, { task, phase })
  // Somebody who works on several tasks can claim them all and run the command once.
  const unclaimed = place.tasks?.filter((id) =>
    ['todo', 'blocked'].includes(project.get('tasks', id)?.status ?? '')
  )
  if (unclaimed?.length)
    console.log(
      `Not claimed yet: ${unclaimed.join(', ')}. A result from before a task is claimed does not count for it.`
    )
  console.log(`Gate ${id} "${nameOf(gate)}" runs: ${gate.check}`)
  const { ref, changed } = commit()
  const { code, signal, end, seconds } = await run(gate.check)
  // The command could have changed the tools that judge it.
  const trouble = engine?.trouble()
  if (trouble) throw Error(trouble.text + ' Nothing was saved.')
  const passed = code === 0
  const how = signal ? `was stopped by ${signal}` : passed ? 'ended well' : `ended with code ${code}`
  const where = `in the folder ${basename(process.cwd())}${ref ? `, at commit ${ref}${changed ? ' with changes that are not committed' : ''}` : ''}`
  const entry = store.change((data, latest) => {
    if (latest.get('gates', id)?.check !== gate.check) throw Error(`Gate ${id} changed while its command ran.`)
    const by = as ?? latest.get('tasks', place.tasks?.[0])?.agent
    const entry = put(
      data,
      'evidence',
      undefined,
      {
        title: `${gate.check.slice(0, 240)} ${how}`,
        text: `It ran for ${seconds} s ${where}.${end ? '\n\n' + end : ''}`,
        kind: 'test',
        result: passed ? 'passed' : 'failed',
        source: 'run',
        gate: id,
        ref,
        ...place,
      },
      by
    )
    verify(data, 'evidence', entry)
    return entry
  })
  const enough = passed && proofFor(gate) !== 'owner'
  console.log(
    `\nSaved as ${entry.id}: the command ${how}.${passed && !enough ? ' The owner still has to agree.' : ''}`
  )
  return code
}
