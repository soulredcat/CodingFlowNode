import { createInterface } from 'node:readline/promises'
import { stripVTControlCharacters } from 'node:util'
import { proofFor, stateOf, trustOf } from './proof.mjs'
import { gatesAfter, gatesOf, phaseState } from './rules.mjs'
import { OWNER, from, nameOf } from './schema.mjs'
import { isGranted } from './bounds.mjs'
import { isIntact, sealed } from './seal.mjs'
import { move } from './save.mjs'
import { Store, put, remove, verify } from './store.mjs'
import { decide, disputesOf } from '../ratings/reviewer.mjs'

// Text from the file must not control the terminal in which the owner decides.
const clean = (value) =>
  stripVTControlCharacters(typeof value === 'string' ? value : (JSON.stringify(value) ?? 'nothing')).replace(
    /[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g,
    ' '
  )
const line = (key, value) => `  ${key}: ${clean(value)}`
const called = (part, entry) => `${part} ${clean(entry.id)} "${clean(nameOf(entry))}"`

const known = ['id', 'seal', 'revision', 'created_at', 'updated_at', 'by']
const all = (entry) =>
  Object.entries(entry)
    .filter(([key]) => !known.includes(key))
    .map(([key, value]) => line(key, value))

// What a proposal would do, with the old words next to the new ones.
function effect(project, { part, entry: id, change, before, removes, rule }) {
  const entry = project.get(part, id)
  if (!entry) return ['  It no longer exists.']
  if (rule) {
    const { nodes, ...area } = project.get('rules', rule) ?? { id: rule }
    return [`  Opens the area of ${called('rules', area)} for this task`, line('area', (nodes ?? []).join(', '))]
  }
  if (removes) return ['  Removes it:', ...all(entry)]
  const fields = Object.entries(change ?? {}).flatMap(([key, value]) => [
    `  ${key}`,
    `    now: ${clean(entry[key] ?? 'nothing')}`,
    `    new: ${clean(value ?? 'nothing')}`,
  ])
  return [
    ...fields,
    ...(before ? [`  Moves it before ${called(part, project.get(part, before) ?? { id: before })}`] : []),
  ]
}

function accept(data, { part, entry, change, before, removes }) {
  if (removes) return remove(data, part, entry)
  if (change) verify(data, part, put(data, part, entry, change, OWNER))
  if (before) move(data, part, entry, before)
}

// Everything that waits for the owner: proposals, entries that were changed by hand, gates that need their word, and
// answers about which a comparison and its review differ.
/** @param {import('./schema.mjs').Project} project */
export function waiting(project) {
  const found = project
    .list('proposals')
    .filter((entry) => entry.status === 'open')
    .map((entry) => ({
      key: 'proposals ' + entry.id,
      title: `Proposal ${clean(entry.id)} by ${clean(entry.by ?? 'somebody')}: ${clean(nameOf(entry))}`,
      lines: [
        `  For ${called(entry.part, project.get(entry.part, entry.entry) ?? { id: entry.entry })}`,
        line('why', entry.text),
        ...effect(project, entry),
      ],
      question: 'Accept it?',
      yes: (data) => {
        accept(data, entry)
        put(data, 'proposals', entry.id, { status: 'accepted' })
      },
      no: (data, answer) => put(data, 'proposals', entry.id, { status: 'declined', answer }),
    }))
  for (const part of sealed)
    for (const entry of project.list(part))
      if (part === 'evidence' ? trustOf(project, entry) === 'unknown' : !isIntact(part, entry))
        found.push({
          key: part + ' ' + entry.id,
          title: `${called(part, entry)} was written by hand, not by the tools`,
          lines: all(entry),
          question: 'Is it right like this?',
          yes: (data) => put(data, part, entry.id, part === 'evidence' ? { source: OWNER } : {}, OWNER),
          no: (data) => remove(data, part, entry.id),
          warning: 'It will be removed.',
        })
  for (const rule of project.list('rules'))
    if (isIntact('rules', rule) && !isGranted(rule))
      found.push({
        key: 'rules ' + rule.id,
        title: `${called('rules', rule)} allows something, by ${clean(rule.by ?? 'somebody')}`,
        lines: all(rule),
        question: 'Do you allow it?',
        yes: (data) => put(data, 'rules', rule.id, {}, OWNER),
        no: (data) => remove(data, 'rules', rule.id),
        warning: 'It will be removed.',
      })
  for (const dispute of disputesOf(project)) {
    const { rating, verdict, check, who, name, does, second } = dispute
    const source = who === 'own' ? undefined : check?.best.find(({ reference }) => reference === who)?.link
    found.push({
      key: `dispute ${rating.id} ${verdict?.key ?? who + ' ' + check.text}`,
      title: verdict
        ? `The ${verdict.key} of ${called('ratings', rating)} are not fair, says ${clean(verdict.by)}`
        : `${called('ratings', rating)}: "${clean(check.text)}" in ${clean(name)}`,
      lines: verdict
        ? [
            line('why', verdict.note),
            ...(verdict.key === 'criteria'
              ? rating.checks.map(({ text, why }) => line(clean(text), why))
              : rating.chosen.map(({ reference, why }) =>
                  line(clean(nameOf(project.get('references', reference) ?? { id: reference })), why)
                )),
          ]
        : [
            line(`${rating.by} says`, does),
            line('source', source ?? check.at ?? check.note),
            line(`${second.by} says`, second.does + (second.note ? ', ' + second.note : '')),
          ],
      question: verdict ? 'Are they fair?' : `Is "${does}" right?`,
      yes: (data) => decide(data, from, dispute, true),
      no: (data, answer) => decide(data, from, dispute, false, answer),
    })
  }
  const word = (gate, entry, part, place) => ({
    key: `gate ${gate.id} ${entry.id}`,
    title: `Gate ${clean(gate.id)} "${clean(nameOf(gate))}" waits for ${called(part, entry)}`,
    lines: [...(gate.text ? [line('gate', gate.text)] : []), ...results(project, place)],
    question: 'Does it pass?',
    yes: (data) => say(data, gate, place, 'passed'),
    no: (data, answer) => say(data, gate, place, 'failed', answer),
  })
  // A command proves itself. Everything else needs somebody who looks at it.
  const open = (gate, place) => proofFor(gate) !== 'run' && stateOf(project, gate, place) !== 'passed'
  for (const task of project.list('tasks'))
    if (task.status === 'review')
      for (const gate of gatesOf(project, task))
        if (open(gate, { task })) found.push(word(gate, task, 'tasks', { tasks: [task.id] }))
  for (const phase of project.list('roadmap'))
    if (phaseState(project, phase.id) === 'gate')
      for (const gate of gatesAfter(project, phase.id))
        if (open(gate, { phase: phase.id })) found.push(word(gate, phase, 'roadmap', { phase: phase.id }))
  return found
}

const results = (project, { tasks = [], phase }) =>
  project
    .list('evidence')
    .filter((entry) => (phase ? entry.phase === phase : entry.tasks?.includes(tasks[0])))
    .slice(-8)
    .map((entry) => line(entry.result ?? 'info', nameOf(entry)))

const say = (data, gate, place, result, text) =>
  put(
    data,
    'evidence',
    undefined,
    {
      title: `The owner says that it ${result}`,
      text,
      kind: 'review',
      result,
      source: OWNER,
      gate: gate.id,
      ...place,
    },
    OWNER
  )

// Ask about one thing after another. ask gets a question and returns what was typed.
export async function review(store, ask, print) {
  const seen = new Set()
  let decided = 0
  for (;;) {
    const project = store.read()
    const item = waiting(project).find(({ key }) => !seen.has(key))
    if (!item) break
    seen.add(item.key)
    print(['', item.title, ...item.lines].join('\n'))
    const answer = (await ask(`${item.question} [y]es, [n]o, Enter for later: `)).trim().toLowerCase()
    const [yes, no] = ['y', 'n'].map(
      (word) => answer !== '' && [word, { y: 'yes', n: 'no' }[word]].includes(answer)
    )
    if (!yes && !no) continue
    if (no && item.warning) print(item.warning)
    const why = no ? (await ask('Why? Enter for nothing: ')).trim() || undefined : undefined
    try {
      store.change((data) => {
        // Only what is still as it was shown can be decided.
        const now = waiting(store.view(data)).find(({ key }) => key === item.key)
        if (!now || now.lines.join('\n') !== item.lines.join('\n')) throw Error('It changed meanwhile.')
        if (yes) now.yes(data)
        else now.no(data, why)
      })
      decided++
    } catch (error) {
      print('Not saved. ' + error.message)
    }
  }
  print(seen.size ? `\n${decided} of ${seen.size} decided.` : 'Nothing waits for you.')
}

// Agents call the tools without a terminal, so only somebody who sits at one gets here.
export async function reviewHere(path) {
  if (!process.stdin.isTTY || !process.stdout.isTTY)
    throw Error('Only the owner decides here, in a terminal of their own. Agents save a proposal instead.')
  const lines = createInterface({ input: process.stdin, output: process.stdout })
  try {
    await review(
      new Store(path),
      (question) => lines.question(question),
      (text) => console.log(text)
    )
  } finally {
    lines.close()
  }
}
