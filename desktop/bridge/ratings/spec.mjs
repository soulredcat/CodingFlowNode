import { BEST, LEAST, OTHERS } from './doubts.mjs'
import { levels, measures } from './format.mjs'

const line = { type: 'string' }
const list = { type: 'array', items: { type: 'object' } }
const lines = { type: 'array', items: { type: 'string' } }
const say = (/** @type {object} */ type, /** @type {string} */ description) => ({ ...type, description })
const tool = (
  /** @type {string} */ name,
  /** @type {string} */ description,
  /** @type {object} */ properties
) => ({
  name,
  description,
  annotations: { readOnlyHint: false, destructiveHint: false },
  inputSchema: { type: 'object', additionalProperties: false, required: [], properties },
})

// What makes a rate worth something. The engine refuses what it can tell, and the rest is up to the one who compares.
export const honest =
  'Be honest. Measure all four repositories the same way and favor none of them, also not this project. Look just as hard in each of them, answer what the code shows and not what a README promises, and say no or partly when it is so, also about your own work. Every answer needs its source, and a no the place where you looked.'

const verdict = {
  type: 'object',
  properties: { fair: { enum: ['yes', 'no'] }, note: line },
  description: 'The reason goes into note, and a no needs one.',
}
export const specs = [
  tool(
    'rate',
    `Rate how well a part of the project is built and how good its technology is, next to the ${BEST} best repositories that do the same job. You compare, and this tool works out rates from 1 to 10 for ready (can people rely on it today: tests, releases, errors, documentation), mature (has it proven itself: old data, rare cases, years of use) and advanced (how modern and capable the technology is: algorithms, parallel work, scale). Innovation is a rate of its own for what only one of the four does. It takes three steps. First fix what will be compared, before you look for answers: title, nodes, criteria (at least ${LEAST} about each of ${measures.join(', ')}), references (the ${BEST} best), search and considered (at least ${OTHERS} others that you looked at and left out). Look for repositories with the same purpose that are well kept and widely used, and search again for every part, because the best for one are seldom the best for another. Then read the code at fixed versions and pass id, technology, uses and answers, once the work on this project is in a commit. What more of them do counts more, and 10 means everything that the best do. At last somebody else checks it with rate_review, and only then it counts. ${honest} Without arguments it lists all rates, and with only an id it reads one comparison with its history: every commit that changed the part, and what it did to the rate. A commit that nobody rated stays empty, so never make up a rate for one. To correct answers, pass the ones that changed. Criteria and repositories stay fixed: after the answers, a change needs why. Learn from these repositories, but write your own code.`,
    {
      id: line,
      title: say(line, 'The part that you rate, such as "Search"'),
      nodes: say(lines, 'The part as symbols or folders of the code map. Work on them gets this comparison.'),
      files: say(lines, 'Its files or folders in Git, only when the names in nodes are no paths'),
      criteria: say(
        list,
        `{text: what a good solution does, about: ${measures.join('|')}, why: why that matters for this part}. All of them, also when you change one. Choose what matters in this part, not what somebody does well.`
      ),
      references: say(
        list,
        `The ${BEST} best for this part, whatever other parts use: {title, link: its https address, version: the tag or commit that you read, stars, why: why it is comparable and one of the best}`
      ),
      search: say(line, 'Where and with which words you looked for similar repositories'),
      considered: say(list, 'Others that you looked at: {title, link, stars, why: why it is not among the best}'),
      why: say(line, 'Why criteria or repositories have to change although they were answered already'),
      technology: say(line, 'What this project builds the part with'),
      uses: say(
        list,
        'What each of them builds this part with, in the order of references: {technology, link: the file that shows it}'
      ),
      answers: say(
        list,
        `{text: the criterion, own: ${levels.join('|')}, at: the symbol of the map that shows it, note: how this project does it or where you looked, best: [{does: ${levels.join('|')}, link}]}. best follows the order of references. A link leads to the file that shows it, or for a no to where it would be, in that repository at that version.`
      ),
      text: say(line, 'What the comparison shows, in a few sentences'),
      tasks: say(lines, 'Tasks that make it better'),
    }
  ),
  tool(
    'rate_review',
    'Check a comparison that somebody else made, because a link that works does not show that the answer is right. Without arguments you get one that waits: its criteria and where to look, without its answers. Open the sources, answer for yourself, and pass the same id with your answers. Every difference is named afterwards, and the rate counts once there is none left. Nobody reviews their own comparison or a part that they worked on.',
    {
      id: line,
      criteria: {
        ...verdict,
        title: 'Whether the criteria are about what matters in this part, and favor nobody',
      },
      repositories: {
        ...verdict,
        title: 'Whether these are the best for this part, and what they are built with is right',
      },
      answers: say(
        list,
        `{text: the criterion, own: ${levels.join('|')}, best: [${levels.join('|')}] in the order of repositories, with null where nothing is asked, note: what you saw}`
      ),
    }
  ),
]
