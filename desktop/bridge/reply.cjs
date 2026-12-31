// Answers for agents. They hold IDs, names, types and links, and fit into one message.
const LIMIT = 32768
const ROOM = 20000
const bytes = (value) => Buffer.byteLength(JSON.stringify(value))

// A refusal that an agent can act on.
class Refusal extends Error {}

const known = [
  [/symbol unavailable/i, 'No symbol has this id in the open map. Find it with search_symbols.'],
  [
    /busy|stopped|cancelled|query unavailable/i,
    'The question took too long or does not fit this map. Check the ids, or ask for less.',
  ],
  [/map closed|map changed|reader closed/i, 'The map was closed or replaced. Call map_status again.'],
  [
    /too large|exceeds limit/i,
    'The question or its answer is too large. Choose fewer steps or one symbol at a time.',
  ],
]
const reasonFor = ({ message = '' }) =>
  known.find(([pattern]) => pattern.test(message))?.[1] ?? 'The map could not answer this question.'

const plain = ({ id, label, type }) => ({ id, label, type })

// A route names every symbol once, with the links that lead to it. Long ones come in parts.
function route({ path, nodes, edges, partial }, after) {
  const symbols = new Map(nodes.map((node) => [node.id, plain(node)]))
  const links = Map.groupBy(edges, (edge) => JSON.stringify([edge.from, edge.to]))
  const steps = path.map((id, i) => {
    const by = i ? links.get(JSON.stringify([path[i - 1], id])) : undefined
    const kinds = Map.groupBy(by ?? [], ({ type, evidence }) => JSON.stringify([type, evidence]))
    return {
      ...(symbols.get(id) ?? { id }),
      ...(by && {
        by: [...kinds.values()].map((same) => {
          const count = same.reduce((sum, edge) => sum + (edge.count ?? 1), 0)
          return { type: same[0].type, evidence: same[0].evidence, ...(count > 1 && { count }) }
        }),
      }),
    }
  })
  const start = after ? Number(after) : 0
  if (!Number.isInteger(start) || start < 0 || start > steps.length)
    throw new Refusal('Unknown page. Start again without after.')
  let [end, room] = [start, ROOM]
  while (end < steps.length && (end === start || room >= bytes(steps[end]))) room -= bytes(steps[end++])
  return {
    found: path.length > 0,
    length: Math.max(0, path.length - 1),
    steps: steps.slice(start, end),
    partial,
    ...(end < steps.length && { more: String(end) }),
  }
}

function shape(tool, result, after) {
  if (tool === 'trace_path') return route(result, after)
  return {
    ...result,
    nodes: result.nodes.map(plain),
    areas: undefined,
    edges: result.edges.map(({ from, to, type, evidence }) => ({ from, to, type, evidence })),
  }
}

module.exports = { LIMIT, ROOM, Refusal, reasonFor, shape }
