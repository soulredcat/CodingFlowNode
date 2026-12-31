#!/usr/bin/env node
const { connect } = require('node:net')
const { homedir } = require('node:os')
const { join } = require('node:path')
const { createInterface } = require('node:readline')

const serverInfo = { name: 'codingflownode', version: '0.1.0' }
const capabilities = { tools: {} }
const versions = ['2026-07-28', '2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']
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
const tools = [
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
    'Find the shortest directed call path between two symbols.',
    ['handle', 'id', 'target'],
    ['exact']
  ),
  tool(
    'impact',
    'List what a change to a symbol may affect: its callers at any distance, or up to depth steps away, the nearest first. Reach counts all of them. Pass more as after. Results may be partial or inferred.',
    ['handle', 'id'],
    ['depth', 'exact', 'after']
  ),
]
let socket, resolveReply, rejectReply
function request(name, args) {
  return new Promise((ok, fail) => {
    resolveReply = ok
    rejectReply = fail
    if (!socket) {
      socket = connect(join(homedir(), '.local', 'run', 'codingflownode', 'agent.sock'))
      socket.on('error', () => socket?.destroy())
      socket.on('close', () => {
        socket = undefined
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
  if (method === 'initialize')
    return {
      serverInfo,
      capabilities,
      protocolVersion: versions.includes(params.protocolVersion) ? params.protocolVersion : versions[1],
    }
  if (method === 'server/discover') return { serverInfo, capabilities, protocolVersions: versions }
  if (method === 'ping') return {}
  if (method === 'tools/list') return { tools }
  if (method === 'tools/call') {
    const spec = tools.find((t) => t.name === params.name)
    const args = params.arguments ?? {}
    if (
      !spec ||
      spec.inputSchema.required.some((k) => !(k in args)) ||
      Object.keys(args).some((k) => !Object.hasOwn(spec.inputSchema.properties, k))
    )
      throw Error()
    try {
      const data = await request(params.name, args)
      return {
        content: [{ type: 'text', text: JSON.stringify(data) }],
        structuredContent: data,
        isError: !!data.error,
      }
    } catch {
      return {
        content: [{ type: 'text', text: 'Open CodingFlowNode, verify a map and enable agent access.' }],
        isError: true,
      }
    }
  }
  throw Error()
}
async function main() {
  for await (const line of createInterface({ input: process.stdin })) {
    let id = null
    try {
      if (Buffer.byteLength(line) > 16384) throw Error()
      const message = JSON.parse(line)
      if (message.id === undefined) continue
      id = message.id
      const result = await route(message)
      console.log(JSON.stringify({ jsonrpc: '2.0', id, result }))
    } catch {
      console.log(JSON.stringify({ jsonrpc: '2.0', id, error: { code: -32600, message: 'Invalid request' } }))
    }
  }
  socket?.end()
}
main()
