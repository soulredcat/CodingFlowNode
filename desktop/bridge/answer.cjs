const { ROOM, Refusal, shape } = require('./reply.cjs')

const operations = {
  search_symbols: 'search',
  symbol_detail: 'detail',
  neighbors: 'neighbors',
  trace_path: 'trace',
  impact: 'impact',
}
const CHANGED =
  'The map changed since then, and pages of two versions do not fit together. Call map_status for its new revision and handle, then start again without after.'

// Answer one question of an agent. A handle belongs to one version of the map, so everything that is asked with it
// comes from that version, or not at all.
/** @param {string} id The connection of the agent */
async function answer(map, id, { name, args = {} }, flowOf) {
  const { version, meta } = map
  const base = { handle: id + '.' + version, revision: meta.revision, coverage: meta.coverage }
  if (name === 'map_status') return base
  if (args.handle !== base.handle)
    throw new Refusal(
      String(args.handle).startsWith(id + '.')
        ? CHANGED
        : 'This handle is not valid here. Call map_status for a new one.'
    )
  if (!Object.hasOwn(operations, name)) throw new Refusal('Unknown tool.')
  const op = operations[name]
  const flow = flowOf(meta.kinds)
  const kinds = flow.length ? flow : ['calls']
  const { text = '', target = '', direction = 'in', depth = 0, after = '', exact = false } = args
  const query = { op, text, id: args.id ?? '', direction, depth, target, exact, planned: false, kinds, room: ROOM }
  // A route is read at once and then divided.
  if (op !== 'trace') query.after = after
  const result = await map.query(query, id, version)
  if (!result) throw new Refusal(CHANGED)
  return { ...base, ...shape(name, result, after) }
}

module.exports = { answer }
