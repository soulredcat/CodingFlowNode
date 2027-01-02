import { time } from '../project/proof.mjs'
import { sealOf } from '../project/seal.mjs'
import { find, put, remove } from '../project/store.mjs'
import { KEEP, changes } from './revision.mjs'

// Write down what Git says about the rated parts, so that everybody sees it, also the app, which never asks Git:
// which rates are about older code, and which commits changed a part without anybody who rated it again.
/** @param {any} data @param {any} project @param {ReturnType<import('./revision.mjs').Revisions['look']>} seen */
export function track(data, project, { moved, commits }) {
  const ratings = project.list('ratings')
  for (const { id, commit, moved_to } of moved)
    if (project.get('ratings', id)?.commit === commit) put(data, 'ratings', id, { moved_to })
  // The oldest first, so that commits of the same second keep their order.
  for (const { id, files, ...fields } of commits.toReversed()) {
    const parts = ratings.filter((rating) => changes(files, rating.files ?? [])).map((rating) => rating.id)
    const last = find(data, 'commits', id)
    // What somebody changed by hand is read from Git again.
    const right = last?.seal === (last && sealOf('commits', last)) && last?.parts?.join('\0') === parts.join('\0')
    if (!right) put(data, 'commits', id, { ...fields, parts })
  }
  const rated = new Set(ratings.flatMap(({ history = [] }) => history.map(({ commit }) => commit)))
  const others = (data.commits ?? []).filter(({ id }) => !rated.has(id))
  const old = others.toSorted((a, b) => time(b.committed_at) - time(a.committed_at)).slice(KEEP)
  for (const { id } of old) remove(data, 'commits', id)
}
