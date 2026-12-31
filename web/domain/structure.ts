import type { Answer, SymbolNode } from './model'

const folders = ['folder', 'directory', 'package', 'app', 'module', 'workspace']
const rank = ({ type }: SymbolNode) => (folders.includes(type) ? 0 : type === 'file' ? 1 : 2)
const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

// What is directly inside one symbol, folders first, with everything that each part holds. The preview of a JSON file
// answers this the same way as the reader of the desktop app.
export function structure(
  items: SymbolNode[],
  get: (id: string) => SymbolNode,
  id: string,
  slice: (rows: SymbolNode[]) => SymbolNode[],
  answer: Answer
): Answer {
  const held = Map.groupBy(items, (item) => item.parent || '')
  const own = (held.get(id) ?? []).toSorted(
    (a, b) => rank(a) - rank(b) || compare(a.label, b.label) || compare(a.id, b.id)
  )
  answer.nodes = slice(own).map(({ id }) => get(id))
  answer.inside = {}
  for (const { id, children } of answer.nodes) {
    if (!children) continue
    const counts: [number, number, number] = [0, 0, 0]
    const todo = [...(held.get(id) ?? [])]
    for (let item = todo.pop(); item; item = todo.pop()) {
      counts[rank(item)]++
      for (const part of held.get(item.id) ?? []) todo.push(part)
    }
    answer.inside[id] = counts
  }
  return answer
}
