import { nameOf } from './schema.mjs'
import { Refusal } from './refusal.mjs'
/** @typedef {import('./schema.mjs').Project} Project @typedef {import('./schema.mjs').Entry} Entry */

// Two agents often find the same thing. These parts hold what somebody would do or read twice.
const parts = ['goals', 'limits', 'requests', 'tasks', 'issues', 'rules', 'decisions', 'memory']
const over = ['done', 'fixed', 'closed', 'dropped', 'replaced']

// The words of a title, in any language, without marks and capital letters.
/** @param {Entry} entry @returns {string[]} */
const wordsOf = (entry) =>
  nameOf(entry)
    .normalize('NFKC')
    .toLowerCase()
    .match(/[\p{L}\p{M}\p{N}]+/gu) ?? []

// Words that many titles share say little and would take long to compare.
const COMMON = 1000
const SHOWN = 3

// All titles of one part, so that a large plan is only read once.
/** @param {Entry[]} entries */
function indexOf(entries) {
  /** @type {Map<string, Entry[]>} */
  const same = new Map()
  /** @type {Map<string, Entry[]>} */
  const having = new Map()
  const sizes = new Map()
  /** @param {Map<string, Entry[]>} map @param {string} key @param {Entry} entry */
  const push = (map, key, entry) => {
    const list = map.get(key)
    if (list) list.push(entry)
    else map.set(key, [entry])
  }
  const add = (/** @type {Entry} */ entry) => {
    const words = wordsOf(entry)
    const own = new Set(words)
    sizes.set(entry, own.size)
    push(same, words.join(' '), entry)
    for (const word of own) push(having, word, entry)
  }
  entries.forEach(add)
  /** @param {Entry} entry */
  const similar = (entry) => {
    const own = new Set(wordsOf(entry))
    /** @type {Map<Entry, number>} */
    const shared = new Map()
    for (const word of own) {
      const others = having.get(word) ?? []
      if (others.length <= COMMON) for (const other of others) shared.set(other, (shared.get(other) ?? 0) + 1)
    }
    return [...shared]
      .map(([other, count]) => ({ other, count, part: count / (own.size + sizes.get(other) - count) }))
      .filter(({ count, part }) => part === 1 || (count >= 3 && part >= 0.6))
      .sort((a, b) => b.part - a.part)
      .slice(0, SHOWN)
      .map(({ other }) => other)
  }
  return { add, same: (/** @type {Entry} */ entry) => same.get(wordsOf(entry).join(' ')) ?? [], similar }
}

// Finds what is already in the plan. A second entry that means the same is refused, and similar ones are named.
/** @param {Project} project */
export function twinsIn(project) {
  /** @type {Map<string, ReturnType<typeof indexOf>>} */
  const known = new Map()
  /** @param {any} part @param {Entry} entry @returns {Entry[]} */
  return (part, entry) => {
    if (!parts.includes(part) || !wordsOf(entry).length) return []
    let index = known.get(part)
    if (!index) known.set(part, (index = indexOf(project.list(part))))
    const twin = index.same(entry).find((other) => {
      // Many tasks have a part with the same name, such as "Write tests".
      if (part === 'tasks') return other.parent === entry.parent && other.phase === entry.phase
      // What comes back after it was solved is new.
      return !over.includes(other.status ?? '')
    })
    if (twin)
      throw new Refusal(
        'duplicate',
        `${part} already has ${twin.id} "${nameOf(twin)}"${twin.status ? ` (${twin.status})` : ''}. Add to that one, or say in the title what is different.`
      )
    const similar = ['tasks', 'issues'].includes(part) ? index.similar(entry) : []
    index.add(entry)
    return similar
  }
}
