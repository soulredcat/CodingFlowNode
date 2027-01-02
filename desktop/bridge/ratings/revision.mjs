import { execFileSync } from 'node:child_process'
import { Refusal } from '../project/refusal.mjs'

// Read from Git which commit a comparison is about. Nothing here writes or goes online, and the file monitor that a
// repository names in its settings is not started.
const quiet = ['--no-optional-locks', '-c', 'core.fsmonitor=false', '--literal-pathspecs']
/** @param {string} folder @param {string[]} args */
const git = (folder, ...args) =>
  execFileSync('git', [...quiet, ...args], {
    cwd: folder,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
    timeout: 20000,
    maxBuffer: 1 << 28,
    // A copy that left out old content must not go online for it.
    env: { ...process.env, GIT_NO_LAZY_FETCH: '1' },
  })
const lines = (/** @type {string} */ text) => text.split('\0').filter(Boolean)
/** @template T @param {() => T} read @returns {T | undefined} */
const found = (read) => {
  try {
    return read()
  } catch {
    return undefined
  }
}

// So many commits stay in the project file, and besides them those that somebody rated.
export const KEEP = 100
const FORMAT = '--format=%x01%H%x00%cI%x00%s%x00'

// Whether a commit changed one of these files, or something in one of these folders.
/** @param {string[]} changed @param {string[]} files */
export const changes = (changed, files) =>
  changed.some((name) => files.some((file) => name === file || name.startsWith(file + '/')))

// The newest commit after another one that changed these files. Commits come with the newest first.
/** @param {{ id: string, files: string[] }[]} commits @param {string} since @param {string[]} files */
function lastChange(commits, since, files) {
  for (const { id, files: changed } of commits) {
    if (id === since) return undefined
    if (changes(changed, files)) return id
  }
  return undefined
}

// The repository of the project: the one that the agent works in, or the one that holds the project file.
export class Revisions {
  /** @param {string[]} folders */
  constructor(folders) {
    this.folders = folders
  }

  // The repository that has one of these files, its commit, and the files as Git names them.
  /** @param {string[]} paths */
  locate(paths) {
    const names = [...new Set(paths.map((path) => path.replace(/^(\.\/)+|\/+$/g, '')).filter(Boolean))]
    for (const folder of new Set(this.folders)) {
      // All in one question, because starting Git takes longer than its answer. It fails before the first commit.
      const said = found(() => git(folder, 'rev-parse', '--show-toplevel', '--show-prefix', 'HEAD').split('\n'))
      if (!said || !names.length) continue
      // A map may name files from the top of the repository or from the folder of one of its apps.
      const [inner, commit] = said.slice(-3, -1)
      const top = said.slice(0, -3).join('\n')
      for (const prefix of new Set(['', inner])) {
        const files = found(() =>
          lines(git(top, 'ls-tree', '-z', '--name-only', 'HEAD', '--', ...names.map((name) => prefix + name)))
        )
        if (files?.length) return { top, files, commit }
      }
    }
    return undefined
  }

  /** @param {string[]} paths */
  find(paths) {
    const place = this.locate(paths)
    if (!place)
      throw new Refusal(
        'proof',
        `A rate belongs to a commit of this project, but no commit here has ${paths.slice(0, 3).join(', ')}. Name files or folders of the project in nodes, and start the tools in its Git repository.`
      )
    return place
  }

  // The commit that a rate belongs to. Work that is in no commit yet has none.
  /** @param {string[]} paths */
  at(paths) {
    const place = this.find(paths)
    const open = lines(git(place.top, 'status', '--porcelain', '-z', '--no-renames', '--', ...place.files))
    if (open.length)
      throw new Refusal(
        'proof',
        `A rate belongs to a commit, but ${open[0].slice(3)} has changes that are in none${open.length > 1 ? `, and ${open.length - 1} more` : ''}. Compare after they are committed.`
      )
    return place
  }

  // What changed after a commit. Undefined when Git cannot tell, as in a copy without its history.
  /** @param {string} commit */
  since(commit) {
    if (!/^[0-9a-f]{40,64}$/.test(commit)) return undefined
    for (const folder of new Set(this.folders)) {
      const head = found(() => git(folder, 'rev-parse', 'HEAD').trim())
      if (!head) continue
      if (head === commit) return { commit, changed: [] }
      const names = ['diff', '--name-only', '-z', '--no-relative', '--no-renames', '--no-ext-diff']
      const changed = found(() => lines(git(folder, ...names, commit, head, '--')))
      if (changed) return { commit: head, changed }
    }
    return undefined
  }

  // The later commit, when one of these files is different there.
  /** @param {string} commit @param {string[]} files */
  movedTo(commit, files, now = this.since(commit)) {
    return now && changes(now.changed, files) ? now.commit : undefined
  }

  // The newest commits with the files that they changed, the newest first.
  /** @param {string} top */
  log(top, most = KEEP) {
    const text = found(() =>
      git(
        top,
        'log',
        '-z',
        '-n',
        String(most),
        '--no-show-signature',
        '--name-only',
        '--no-renames',
        FORMAT,
        'HEAD'
      )
    )
    return (text ?? '').split('\x01').flatMap((part) => {
      const [id, committed_at, subject, ...names] = part.split('\0')
      if (!/^[0-9a-f]{40,64}$/.test(id)) return []
      const files = names.map((name) => name.replace(/^\n/, '')).filter(Boolean)
      return [{ id, committed_at, title: subject.trim().slice(0, 200) || id.slice(0, 7), files }]
    })
  }

  // What happened to the rated parts of a project. It is asked before the project file is locked for the others.
  /** @param {any} project */
  look(project) {
    /** @type {any[]} */
    const ratings = project.list('ratings').filter((/** @type {any} */ { files }) => files?.length)
    const place = ratings.length ? this.locate(ratings.flatMap(({ files }) => files).slice(0, 200)) : undefined
    const commits = place ? this.log(place.top) : []
    // Many of them share a commit, so Git is asked once for each.
    const known = new Map()
    const moved = ratings.flatMap(({ id, commit, files, moved_to }) => {
      if (!commit || moved_to) return []
      if (!known.has(commit)) known.set(commit, this.since(commit))
      const now = this.movedTo(commit, files, known.get(commit))
      return now ? [{ id, commit, moved_to: lastChange(commits, commit, files) ?? now }] : []
    })
    return { moved, commits }
  }
}
