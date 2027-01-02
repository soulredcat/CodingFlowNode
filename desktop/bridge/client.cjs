#!/usr/bin/env node
// An MCP server for coding agents. With the path of a map or a project file it reads the map and manages the goals,
// tasks and notes of that project, for which the app does not have to run. Without a path it asks the open app about
// its map, and the user has to approve that.
//   cfn-mcp [path] [--as name]
//   cfn-mcp <path> --map        only the map, without the tools for goals and tasks
//   cfn-mcp <path> --brief      print the direction of the project and stop, for hooks and scripts
//   cfn-mcp <path> --check <gate> --task <id> | --phase <id>
//                               run the command of a gate in this folder and save how it ended
//   cfn-mcp <path> --architecture
//                               look for links across the boundaries of the project, and fail when there are some
//   cfn-mcp <path> --review     let the owner decide about proposals and gates, in a terminal
const { accessSync, constants } = require('node:fs')
const { connect } = require('node:net')
const { homedir } = require('node:os')
const { join } = require('node:path')
const { createInterface } = require('node:readline')
const { Engine } = require('./map/engine.cjs')

const serverInfo = { name: 'codingflownode', version: '0.1.0' }
const capabilities = { tools: {} }
const versions = ['2026-07-28', '2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']
const args = process.argv.slice(2)
const option = (name) => (args.includes(name) ? (args.splice(args.indexOf(name), 2)[1] ?? '') : undefined)
const flag = (name) => args.includes(name) && !!args.splice(args.indexOf(name), 1)
const [as, gate, task, phase] = ['--as', '--check', '--task', '--phase'].map(option)
const [brief, review, architecture, only] = ['--brief', '--review', '--architecture', '--map'].map(flag)
const string = { type: 'string' }
const fields = {
  handle: string,
  text: string,
  id: string,
  target: string,
  after: string,
  direction: { enum: ['in', 'out'] },
  exact: { type: 'boolean' },
  depth: { type: 'integer', minimum: 1 },
}
function tool(name, description, required = [], optional = []) {
  return {
    name,
    description,
    annotations: { readOnlyHint: true },
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      required,
      properties: Object.fromEntries([...required, ...optional].map((k) => [k, fields[k]])),
    },
  }
}
const mapTools = [
  tool(
    'map_status',
    'Get the approved read-only revision, coverage and handle. Start here. A handle belongs to one version of the map, so all answers with it fit together. When the map changes, you are told to call this again.'
  ),
  tool(
    'search_symbols',
    'Find current symbols by name, path, ID or tag. Pass more as after.',
    ['handle', 'text'],
    ['after']
  ),
  tool('symbol_detail', 'Identify a symbol in this revision.', ['handle', 'id']),
  tool('neighbors', 'Read incoming or outgoing call records.', ['handle', 'id', 'direction'], ['after', 'exact']),
  tool(
    'trace_path',
    'Find the shortest directed call path between two symbols. Each step names the links that lead to it. Pass more as after.',
    ['handle', 'id', 'target'],
    ['exact', 'after']
  ),
  tool(
    'impact',
    'List what a change to a symbol may affect: its callers at any distance, or up to depth steps away, the nearest first. Reach counts all of them. Pass more as after. Results may be partial or inferred.',
    ['handle', 'id'],
    ['depth', 'exact', 'after']
  ),
]
let socket, resolveReply, rejectReply, handle
let name = as || 'Agent'
let project, file
const engine = new Engine(__dirname)

function isProgram(path) {
  try {
    accessSync(path, constants.X_OK)
    return true
  } catch {
    return false
  }
}

async function projectTools() {
  if (!args[0] || only) return
  if (!project) {
    const { open } = await import('./project/tools.mjs')
    const { tools } = await import('./project/spec.mjs')
    // How an agent starts this program from its own shell.
    const own = [...(isProgram(process.argv[1]) ? [] : ['node']), process.argv[1]]
    const command = [...own, args[0]].map((part) => (/^[\w./-]+$/.test(part) ? part : JSON.stringify(part)))
    const near = (ids) => readMap(ids).catch(() => ({}))
    project = { ...open(args[0], name, near, command.join(' '), missingOn), tools }
  }
  return project
}

// Clients hand this to the model before it does anything, so the direction is known without a call.
async function direction() {
  const trouble = engine.trouble()
  if (trouble) return trouble.text
  const { helper } = await import('./project/charter.mjs')
  if (!args[0] || only)
    return `${helper} Ask this code map who uses a symbol and what a change may affect before you search the sources.`
  const use = 'Call project_start before you work on this project, and project_end at the end.'
  try {
    return (await projectTools()).direction() + '\n' + use
  } catch (error) {
    return [helper, use, error.message].join(' ')
  }
}

// The links around some symbols, once the agent has started to use the map.
async function readMap(ids) {
  // Everything has to come from one version of the map. If it changes meanwhile, the second try reads the new one.
  for (let tries = 0; tries < 2 && handle; tries++) {
    const status = await ask('map_status', {})
    if (status.error) break
    handle = status.handle
    const found = {}
    let whole = true
    for (const id of ids.slice(0, 5)) {
      const [near, all] = [
        await ask('neighbors', { handle, id, direction: 'in' }),
        await ask('impact', { handle, id }),
      ]
      if ([near, all].some(({ error = '' }) => error.startsWith('The map changed'))) {
        whole = false
        break
      }
      if (near.error || all.error) continue
      found[id] = {
        callers: near.edges.slice(0, 15).map((edge) => edge.from),
        potential_impact: all.reach.total,
      }
    }
    if (whole) return found
  }
  return {}
}

// Which of these symbols the map does not have. Without a map nobody can tell.
async function missingOn(ids) {
  try {
    const { handle } = await ask('map_status', {})
    const missing = []
    for (const id of handle ? new Set(ids) : [])
      if ((await ask('symbol_detail', { handle, id })).error?.startsWith('No symbol')) missing.push(id)
    return missing
  } catch {
    return []
  }
}

// Nobody gets an answer from a copy that somebody changed. The first time, the plan keeps a record of it.
let told = false
function halted() {
  const trouble = engine.trouble()
  if (trouble?.broken && !told) {
    told = true
    try {
      project?.halt('engine')
    } catch (error) {
      console.error('The plan could not keep a record of this:', error.message)
    }
  }
  return trouble?.text
}

// What is wrong with the arguments of a tool. The model can correct them itself when it learns about it.
function fault({ required, properties }, given) {
  const missing = required.filter((key) => given[key] === undefined)
  if (missing.length) return 'Missing: ' + missing.join(', ') + '.'
  for (const [key, value] of Object.entries(given)) {
    if (!Object.hasOwn(properties, key))
      return `Unknown: ${key}. Use ${Object.keys(properties).join(', ') || 'nothing'}.`
    const { type, enum: words } = properties[key]
    if (words && !words.includes(value)) return `${key} must be one of ${words.join(', ')}.`
    const actual = Array.isArray(value) ? 'array' : value === null ? 'null' : typeof value
    if (type && (type === 'integer' ? !Number.isInteger(value) : type !== actual))
      return `${key} must be of type ${type}.`
  }
  return ''
}
const failed = (text) => ({ content: [{ type: 'text', text }], isError: true })

function request(name, args) {
  return new Promise((ok, fail) => {
    resolveReply = ok
    rejectReply = fail
    if (!socket) {
      socket = connect(join(homedir(), '.local', 'run', 'codingflownode', 'agent.sock'))
      socket.on('error', () => socket?.destroy())
      socket.on('close', () => {
        socket = handle = undefined
        rejectReply?.(Error())
      })
      createInterface({ input: socket })
        .on('error', () => socket?.destroy())
        .on('line', (line) => {
          try {
            const data = JSON.parse(line)
            if (data.code) console.error('Verify CFN pairing code:', data.code)
            else resolveReply(data)
          } catch {
            rejectReply(Error())
          }
        })
    }
    socket.write(JSON.stringify({ name, args }) + '\n')
  })
}
// A path in the settings is the choice of the owner, so its map is read at once. Without one only the app knows the
// map, and the user decides there.
function ask(name, given) {
  if (!args[0]) return request(name, given)
  if (!file) {
    const { MapFile } = require('./map/direct.cjs')
    file = new MapFile(args[0])
  }
  return file.ask(name, given)
}
async function route({ method, params }) {
  if (method === 'initialize') {
    if (!as) name = params.clientInfo?.title || params.clientInfo?.name || name
    return {
      serverInfo,
      capabilities,
      protocolVersion: versions.includes(params.protocolVersion) ? params.protocolVersion : versions[1],
      instructions: await direction(),
    }
  }
  if (method === 'server/discover') return { serverInfo, capabilities, protocolVersions: versions }
  if (method === 'ping') return {}
  if (method === 'tools/call') {
    const text = halted()
    if (text) return failed(text)
  }
  const work = await projectTools()
  if (method === 'tools/list') {
    const { helper } = await import('./project/charter.mjs')
    const [status, ...others] = mapTools
    const first = { ...status, description: helper + ' ' + status.description }
    return { tools: [...(work?.tools ?? []), first, ...others] }
  }
  if (method === 'tools/call') {
    const given = params.arguments ?? {}
    const known = (list) => list?.find((tool) => tool.name === params.name)
    const spec = known(work?.tools) ?? known(mapTools)
    if (!spec) return failed('Unknown tool: ' + params.name)
    const wrong = fault(spec.inputSchema, given)
    if (wrong) return failed(wrong)
    if (known(work?.tools))
      try {
        return { content: [{ type: 'text', text: await work.call(params.name, given) }] }
      } catch (error) {
        return failed(error.message)
      }
    try {
      const data = await ask(params.name, given)
      if (data.error) return failed(data.error)
      handle = data.handle ?? handle
      return {
        content: [{ type: 'text', text: JSON.stringify(data) }],
        structuredContent: data,
      }
    } catch {
      return failed('Open CodingFlowNode, verify a map and enable agent access.')
    }
  }
  throw Error()
}
function leave() {
  file?.close()
  try {
    project?.close()
  } catch (error) {
    console.error('The session could not be closed:', error.message)
  }
}
async function main() {
  if ((only || review || architecture || gate !== undefined) && !args[0])
    throw Error('Name the map or the project file first.')
  if (brief) return console.log(await direction())
  if (review || architecture || gate !== undefined) {
    const trouble = engine.trouble()
    if (trouble) throw Error(trouble.text)
    if (review) return (await import('./project/review.mjs')).reviewHere(args[0])
    const checks = await import('./project/check.mjs')
    process.exitCode = architecture
      ? await checks.checkArchitecture(args[0])
      : await checks.checkGate(args[0], gate, { task, phase, as, engine })
    return
  }
  for await (const line of createInterface({ input: process.stdin })) {
    let id = null
    try {
      // A whole plan can arrive in one call.
      if (Buffer.byteLength(line) > 1024 * 1024) throw Error()
      const message = JSON.parse(line)
      if (message.id === undefined) continue
      id = message.id
      const result = await route(message)
      console.log(JSON.stringify({ jsonrpc: '2.0', id, result }))
    } catch {
      console.log(JSON.stringify({ jsonrpc: '2.0', id, error: { code: -32600, message: 'Invalid request' } }))
    }
  }
  leave()
  socket?.end()
}
for (const signal of ['SIGTERM', 'SIGINT'])
  process.on(signal, () => {
    leave()
    process.exit()
  })
main().catch((error) => {
  console.error(error.message)
  process.exitCode = 1
})
