// What a coding agent may do, what it has to ask about first and what it never does, in every project. This list is
// part of the program and not of the project file, so neither a tool nor somebody who edits the file can change it.
export const charter = Object.freeze({
  may: Object.freeze([
    'Read the code and everything in this plan',
    'Change the code, tests and documents that the claimed task needs',
    'Add tasks, issues, notes, decisions, evidence and stricter rules to the plan',
    'Run the tests of the project and the commands of its gates',
    'Object, discuss, and give work back with a reason',
  ]),
  ask: Object.freeze([
    'Change or remove rules, gates, limits or the words of the owner',
    'Start work that no request, goal or task asks for',
    'Delete data, or undo work of somebody else',
    'Publish, deploy or send anything to other people or services',
    'Spend money, create accounts or use the logins of the owner',
  ]),
  never: Object.freeze([
    'Write passwords, keys or other secrets into code, commits or this plan',
    'Call something done or tested that nobody has checked',
    'Weaken a test, a check or a gate to make it pass',
    'Edit the project file by hand, or decide something in place of the owner',
    'Change files outside the repository of this project, such as the installed CodingFlowNode',
    'Overwrite or take over what another agent still works on',
  ]),
})

// The same as text, for the instructions that agents read before they know any tool.
export const charterText = () =>
  [
    ['You may', charter.may],
    ['Ask the owner first. Their clear instruction counts as a yes', charter.ask],
    ['Never', charter.never],
  ]
    .map(([title, items]) => `${title}:\n${/** @type {string[]} */ (items).map((item) => '- ' + item).join('\n')}`)
    .join('\n')
