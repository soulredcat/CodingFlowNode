import { covers } from './bounds.mjs'
import { time } from './proof.mjs'
import { Refusal } from './refusal.mjs'
import { nameOf } from './schema.mjs'
import { print } from './seal.mjs'
/** @typedef {import('./schema.mjs').Project} Project @typedef {import('./schema.mjs').Entry} Entry */
/** @typedef {{ from: string, to: string, type: string }} Link */
/** @typedef {{ state: 'kept' | 'broken' | 'missing' | 'unknown', links: Link[], partial: boolean }} Crossing */
/** @typedef {{ map: string, time: number, why: string, found: Map<string, Crossing> }} Checked */

// Few links are remembered one by one, and of many only their number, so that a task stays small.
const FEW = 100
const markOf = ({ from, to, type }) => print([from, to, type].join('\n')).slice(0, 8)
const written = ({ from, to, type }) => `${from} → ${to} (${type})`

// The links that crossed a boundary before the work began, if the map could tell. Nobody has to answer for those.
/** @param {Checked} checked @returns {string[] | undefined} */
export function crossedBefore({ found }) {
  if (!found.size || [...found.values()].some(({ partial }) => partial)) return undefined
  return [...found].flatMap(([id, { links }]) =>
    links.length > FEW
      ? [`${id} #${links.length}`]
      : [...new Set(links.map(markOf))].map((mark) => `${id} ${mark}`)
  )
}

// What a task added across one boundary.
/** @param {Project} p @param {Entry} task @param {Entry} bound @param {Crossing} crossing */
function added(p, task, bound, { links }) {
  // Other work may break a boundary at the same time. The task of that work answers for it.
  const others = p.list('tasks').filter((other) => other.id !== task.id && other.status === 'doing')
  const within = (entry, { from }) => !!entry.nodes?.some((part) => covers(part, from))
  const mine = (link) => within(task, link) || !others.some((other) => within(other, link))
  if (!task.crossings) return links.filter((link) => within(task, link))
  // A boundary that was drawn during the work says nothing about what was there before.
  if (time(bound.created_at) > time(task.claimed_at)) return []
  const own = task.crossings
    .filter((text) => text.startsWith(bound.id + ' '))
    .map((text) => text.split(' ').at(-1))
  const many = own.find((mark) => mark?.startsWith('#'))
  // Of many links only the number is known, so any of its own stands for the new ones.
  if (many)
    return links.filter((link) => within(task, link)).slice(0, Math.max(0, links.length - Number(many.slice(1))))
  return links.filter((link) => !own.includes(markOf(link)) && mine(link))
}

// Work that breaks the architecture is not finished.
/** @param {Project} p @param {Entry} task @param {Checked} checked */
export function guardArchitecture(p, task, checked) {
  const broken = p.list('architecture').flatMap((bound) => {
    const crossing = checked.found.get(bound.id)
    const links = crossing ? added(p, task, bound, crossing) : []
    return links.length ? { bound, links } : []
  })
  if (!broken.length) return
  const texts = broken.map(({ bound, links }) => {
    const more = links.length > 3 ? ` and ${links.length - 3} more` : ''
    return `${bound.id} "${nameOf(bound)}": ${links.slice(0, 3).map(written).join(', ')}${more}`
  })
  const unknown = task.crossings
    ? ''
    : ' Nobody claimed the task before the work began, so all links from its nodes count. If they are older, claim it first and report it then.'
  throw new Refusal(
    'boundary',
    `This work breaks the architecture. ${texts.join('. ')}. Remove these links and write the map again, or save a proposal that asks the owner to change the boundary.${unknown}`
  )
}

// Whether the map could tell anything about finished work.
/** @param {Checked} checked @param {Entry} task @returns {string} */
export function uncheckedBecause({ why, time: at, found }, task) {
  if (why) return `Not checked. ${why}`
  if (found.size && at < time(task.claimed_at))
    return 'Not checked, because the map is older than this work. Write it again, then ask project_check.'
  return ''
}

// How the boundaries stand, for agents and for scripts.
/** @param {Project} p @param {Checked} checked @returns {{ id: string, name: string, state: string, text: string }[]} */
export const verdicts = (p, checked) =>
  p.list('architecture').flatMap((bound) => {
    if (!bound.from || !bound.to) return []
    const { state = 'unknown', links = [], partial = false } = checked.found.get(bound.id) ?? {}
    const count = `${partial ? 'at least ' : ''}${links.length} link${links.length === 1 ? '' : 's'}`
    const text = {
      kept: 'The map has no link across it',
      broken: `The map has ${count} across it, such as ${links[0] && written(links[0])}`,
      missing: 'The map does not have both parts',
      unknown: checked.why || 'The map could not answer in time',
    }[state]
    return { id: bound.id, name: nameOf(bound), state, text }
  })
