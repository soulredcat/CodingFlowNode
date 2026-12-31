#!/usr/bin/env node
// An MCP server for coding agents. It asks the open app about its code map. With the path of a map or a project
// file it also manages the goals, tasks and notes of that project, for which the app does not have to run.
//   cfn-mcp [path] [--as name]
//   cfn-mcp <path> --brief      print the direction of the project and stop, for hooks and scripts
const { connect } = require('node:net')
const { homedir } = require('node:os')
const { join } = require('node:path')
const { createInterface } = require('node:readline')

const serverInfo = { name: 'codingflownode', version: '0.1.0' }
const capabilities = { tools: {} }
const versions = ['2026-07-28', '2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']
const args = process.argv.slice(2)
const as = args.includes('--as') ? args.splice(args.indexOf('--as'), 2)[1] : undefined
const brief = args.includes('--brief') && !!args.splice(args.indexOf('--brief'), 1)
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
    outputSchema: { type: 'object', additionalProperties: true },
  }
}
const mapTools = [
  tool('map_status', 'Get the approved read-only revision, coverage and handle. Start here.'),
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
let project

async function projectTools() {
  if (!args[0]) return
  if (!project) {
    const { open } = await import('./project/tools.mjs')
    const { tools } = await import('./project/spec.mjs')
    project = { ...open(args[0], name, readMap), tools }
  }
  return project
}

// Clients hand this to the model before it does anything, so the direction is known without a call.
async function direction() {
  const use = 'Call project_start before you work on this project, and project_end at the end.'
  try {
    return (await projectTools()).direction() + '\n' + use
  } catch (error) {
    return use + ' ' + error.message
  }
}

// The links around some symbols, once the user has approved access to the open map.
async function readMap(ids) {
  const found = {}
  for (const id of ids.slice(0, 5)) {
    if (!socket || !handle) break
    const [near, all] = [
      await request('neighbors', { handle, id, direction: 'in' }),
      await request('impact', { handle, id }),
    ]
    if (near.error || all.error) continue
    found[id] = {
      callers: near.edges.slice(0, 15).map((edge) => edge.from),
      potential_impact: all.reach.total,
    }
  }
  return found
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
async function route({ method, params }) {
  if (method === 'initialize') {
    if (!as) name = params.clientInfo?.title || params.clientInfo?.name || name
    return {
      serverInfo,
      capabilities,
      protocolVersion: versions.includes(params.protocolVersion) ? params.protocolVersion : versions[1],
      ...(args[0] && { instructions: await direction() }),
    }
  }
  if (method === 'server/discover') return { serverInfo, capabilities, protocolVersions: versions }
  if (method === 'ping') return {}
  const work = await projectTools()
  if (method === 'tools/list') return { tools: [...(work?.tools ?? []), ...mapTools] }
  if (method === 'tools/call') {
    const given = params.arguments ?? {}
    const known = (list) => list?.find((tool) => tool.name === params.name)
    const spec = known(work?.tools) ?? known(mapTools)
    if (!spec) return failed('Unknown tool: ' + params.name)
    const wrong = fault(spec.inputSchema, given)
    if (wrong) return failed(wrong)
    if (known(work?.tools))
      try {
        return { content: [{ type: 'text', text: JSON.stringify(await work.call(params.name, given)) }] }
      } catch (error) {
        return failed(error.message)
      }
    try {
      const data = await request(params.name, given)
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
  try {
    project?.close()
  } catch (error) {
    console.error('The session could not be closed:', error.message)
  }
}
async function main() {
  if (brief) return console.log(await direction())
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
void main()
