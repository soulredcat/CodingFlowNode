// What the tools keep agents from doing. The kind is counted in the session, so the owner sees what it was good for.
//   duplicate  work that is already in the plan, or that somebody else does
//   proof      something counts as finished without what it needs
//   overwrite  a change on top of one that nobody has read
//   early      work before its turn: open needs or gates
//   limit      work in a closed area
//   owner      a change that only the owner makes
//   boundary   a new link across a boundary of the architecture
export const kinds = ['duplicate', 'proof', 'overwrite', 'early', 'limit', 'owner', 'boundary']

export class Refusal extends Error {
  /** @param {string} kind @param {string} message */
  constructor(kind, message) {
    super(message)
    this.kind = kind
  }
}
