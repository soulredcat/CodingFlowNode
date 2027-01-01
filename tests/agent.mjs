import { spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { review } from '../desktop/bridge/project/review.mjs'
import { sealOf } from '../desktop/bridge/project/seal.mjs'
import { Store } from '../desktop/bridge/project/store.mjs'

export const folder = (t) => {
  const path = mkdtempSync(join(tmpdir(), 'cfn-project-'))
  t.after(() => rmSync(path, { force: true, recursive: true }))
  return path
}

// Evidence as the tools write it.
export const proof = (fields) => {
  const entry = { title: 'Ok', result: 'passed', by: 'me', ...fields }
  return { ...entry, seal: sealOf('evidence', entry) }
}

// A coding agent that uses the MCP tools of a project file.
export async function agent(t, file, name = 'agent', ...flags) {
  const own = flags.find((flag) => flag.client)?.client ?? 'desktop/bridge/client.cjs'
  const words = [file, ...flags].filter((word) => typeof word === 'string')
  const child = spawn(process.execPath, [own, ...words], {
    env: { HOME: '/nonexistent' },
    stdio: ['pipe', 'pipe', 'inherit'],
  })
  // Tests that care about the end of a session end it themselves.
  t.after(() => child.kill('SIGKILL'))
  const waiting = new Map()
  createInterface({ input: child.stdout }).on('line', (line) => {
    const { id, result, error } = JSON.parse(line)
    waiting.get(id)(result ?? { error })
  })
  let count = 0
  const ask = (method, params) =>
    new Promise((ok) => {
      waiting.set(++count, ok)
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: count, method, params }) + '\n')
    })
  await ask('initialize', { protocolVersion: '2025-11-25', clientInfo: { name } })
  const call = async (tool, args = {}) => {
    const { content, isError } = await ask('tools/call', { name: tool, arguments: args })
    if (isError) throw Error(content[0].text)
    return JSON.parse(content[0].text)
  }
  const end = (signal) =>
    new Promise((ok) => {
      child.on('exit', ok)
      if (signal) child.kill(signal)
      else child.stdin.end()
    })
  const save = (part, fields, id) => call('project_save', { part, fields, ...(id && { id }) })
  return { ask, call, save, end }
}

// A project file with one agent and its owner.
export const setup = async (t) => {
  const file = join(folder(t), 'shop.project.json')
  const store = new Store(file)
  // The owner types these answers, one for each question.
  const decide = async (...answers) => {
    const said = []
    await review(
      store,
      async (question) => (said.push(question), answers.shift() ?? ''),
      (text) => said.push(text)
    )
    return said.join('\n')
  }
  return {
    file,
    store,
    decide,
    me: await agent(t, file, 'me'),
    read: () => JSON.parse(readFileSync(file, 'utf8')),
  }
}
