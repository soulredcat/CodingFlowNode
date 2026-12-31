// Links that are followed while a program runs. Others, such as imports, tell how it is put together.
const followed = new Set(
  'calls requests queries reads writes sends emits publishes subscribes handles triggers renders'.split(' ')
)

/** @param {string[]} kinds @returns {string[]} */
export const flowOf = (kinds) => (kinds.includes('calls') ? kinds.filter((kind) => followed.has(kind)) : [])
