import { kept } from '../ratings/format.mjs'
import { sections } from './schema.mjs'
/** @typedef {import('./schema.mjs').Entry} Entry */

// Parts whose entries stay as they were written.
export const sealed = [
  'rules',
  'gates',
  'limits',
  'architecture',
  'evidence',
  'proposals',
  'ratings',
  'references',
  'commits',
]

// A short print of a text. It is no secret, and it does not stop a program that wants to deceive.
/** @param {string} text */
export function print(text) {
  let [a, b] = [0x9e3779b9, 0x85ebca6b]
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0
    a = Math.imul(a ^ code, 0x9e3779b1)
    b = Math.imul(b ^ code, 0x5f356495)
    a ^= b >>> 15
    b ^= a >>> 13
  }
  return [a, b].map((part) => (part >>> 0).toString(16).padStart(8, '0')).join('')
}

// The print of an entry. The tools write it along, so a later change by hand is noticed.
/** @param {string} section @param {Entry} entry */
export function sealOf(section, entry) {
  const { fields } = sections[section]
  // What is assumed anyway leaves no print, so a field that is added to the format later does not break old seals. An
  // undefined field leaves none either, because it never gets into the file.
  const assumed = (/** @type {string} */ key) => (Array.isArray(fields[key]) ? fields[key][0] : undefined)
  const parts = Object.entries(entry)
    .filter(([key, value]) => key !== 'seal' && value !== undefined && value !== assumed(key))
    .sort(([a], [b]) => (a < b ? -1 : 1))
  return print(section + JSON.stringify(parts))
}

/** @type {WeakMap<Entry, boolean>} */
const known = new WeakMap()
// Whether an entry is still what the tools wrote. One without a seal was written by hand from the start. People may do
// that with everything except ratings, which only the tools can work out. An entry that was read never changes, so this
// is worked out once.
/** @param {string} section @param {Entry} entry */
export function isIntact(section, entry) {
  let intact = known.get(entry)
  if (intact === undefined)
    known.set(entry, (intact = entry.seal ? entry.seal === sealOf(section, entry) : !kept.includes(section)))
  return intact
}
