// A comparison of a cart with three made-up repositories, as an agent sends it in two calls.
import { dirname } from 'node:path'
import { repository, setup } from './agent.mjs'

export const references = ['alpha', 'beta', 'gamma'].map((name, place) => ({
  title: name,
  link: 'https://git.example/' + name + '/shop',
  version: 'v' + (place + 1),
  stars: 1000 * (place + 1),
  why: 'Sells things in the same way, and many shops run on it.',
}))
export const at = (place, path = 'src/a.ts') => `${references[place].link}/blob/v${place + 1}/${path}`
export const best = (...answers) => answers.map((does, place) => ({ does, link: at(place) }))
export const [yes, partly, no] = ['yes', 'partly', 'no']
const row = (about, text, own, ...does) => ({ about, text, own, does })
export const rows = [
  // Worth 3, 3 and 2. This project gets 3 and 1.5 of these 8.
  row('ready', 'Counts in cents', yes, yes, yes, yes),
  row('ready', 'Holds the stock', partly, yes, yes, yes),
  row('ready', 'Repeats failed calls', no, yes, yes, no),
  // Worth 3, 1 and 0.5. This project gets 3.5 of these 4.5.
  row('mature', 'Opens old orders', yes, yes, yes, yes),
  row('mature', 'Runs for years', no, yes, no, no),
  row('mature', 'Knows every currency', yes, partly, no, no),
  // Worth 1, 0.5 and 2. This project gets 1 of these 3.5.
  row('advanced', 'Works without a network', yes, no, yes, no),
  row('advanced', 'Speaks many languages', no, partly, no, no),
  row('advanced', 'Predicts the stock', no, yes, yes, no),
  // What only one of the four does: this project, and beta.
  row('innovation', 'Sorts the cart by shelf', yes, no, no, no),
  row('innovation', 'Reads a list on paper', no, no, yes, no),
  row('innovation', 'Splits the bill', no, no, no, no),
]
export const criteria = rows.map(({ about, text }) => ({ about, text, why: 'People pay with it.' }))
export const answer = ({ text, own, does }) => ({ text, own, note: 'In cart.ts', best: best(...does) })
export const answers = rows.map(answer)
export const plan = {
  title: 'Cart',
  nodes: ['shop/cart.ts'],
  criteria,
  references,
  search: 'Searched a code host for carts with more than 500 stars.',
  considered: ['delta', 'epsilon'].map((title) => ({
    title,
    link: 'https://git.example/' + title,
    stars: 90,
    why: 'Nobody looks after it any more.',
  })),
}
export const result = {
  technology: 'TypeScript',
  uses: ['Rust', 'Go', 'PHP'].map((technology, place) => ({ technology, link: at(place, 'README.md') })),
  answers,
}

// Both steps of one agent.
export async function compare(agent, planned = {}, answered = {}) {
  const { planned: id } = await agent.call('rate', { ...plan, ...planned })
  return agent.call('rate', { id, ...result, ...answered })
}

// Somebody else who comes to the same answers, or to others.
export async function confirm(agent, id, { others = {}, rows: known = rows, ...rest } = {}) {
  const sheet = await agent.call('rate_review', { id })
  const answers = sheet.criteria.map(({ text, own, best }) => {
    const row = { ...known.find((row) => row.text === text), ...others[text] }
    return {
      text,
      ...(own && { own: row.own }),
      ...(best && { best: best.map((link, i) => link && row.does[i]) }),
    }
  })
  const fair = { fair: 'yes' }
  const choices = Object.fromEntries(sheet.decide.map((key) => [key, fair]))
  return agent.call('rate_review', { id: sheet.id, ...choices, answers, ...rest })
}

// A shop with its plan in a repository of its own.
export async function shop(t) {
  const all = await setup(t)
  const commit = repository(dirname(all.file))
  const first = commit({ 'shop/cart.ts': 'let total = 0\n', 'shop/post.ts': 'send()\n' })
  return { ...all, folder: dirname(all.file), commit, first }
}
