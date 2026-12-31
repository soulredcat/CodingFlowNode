import { useEffect, useRef, useState } from 'react'
import { Moon, Sun, CheckCircle2, X, AlertTriangle } from 'lucide-react'
import { LIMIT } from '../../../desktop/bridge/project/schema.mjs'
import { nativeSource, type ProjectSource, type Session, type SessionEvent, type Source } from '../../domain/model'
import { baseOf, canFollow, dropped, follow, isProject, pick, type Handle } from '../../domain/follow'
import { preview } from '../../domain/preview'
import Workspace from '../Workspace'
import { Landing } from './Landing'

const desktop = window.desktop

async function readProject(file: File): Promise<ProjectSource> {
  if (file.size > LIMIT) throw Error(`The project file is larger than ${LIMIT / 1048576} MiB.`)
  return { name: file.name, text: await file.text(), updated: file.lastModified }
}

export default function App() {
  const [dark, setDark] = useState(() => {
    try {
      return localStorage.getItem('theme') !== 'light'
    } catch {
      return true
    }
  })
  const [event, setEvent] = useState<SessionEvent>({ map: null })
  const [drag, setDrag] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  // Every version of a file has its own source. The views of the map ask again when it changes.
  const source = useRef<{ key: string; read: Source } | null>(null)
  const generation = useRef(0)
  const unfollow = useRef<(() => void) | undefined>(undefined)
  const unfollowProject = useRef<(() => void) | undefined>(undefined)
  const { map, project, error, loading } = event
  const open = () => {
    if (desktop) void desktop.open()
    else if (canFollow()) void pick().then(loadAll).catch(fail)
    else input.current?.click()
  }
  const leave = () => {
    unfollow.current?.()
    unfollowProject.current?.()
    unfollow.current = unfollowProject.current = undefined
    return ++generation.current
  }
  const close = () => {
    leave()
    if (desktop) void desktop.close()
    else {
      source.current = null
      setEvent({ map: null })
    }
  }
  const fail = (e: unknown) =>
    setEvent((s) => ({ ...s, loading: false, error: e instanceof Error ? e.message : 'Unable to open map.' }))
  useEffect(
    () =>
      desktop?.subscribe((next) => {
        if (!('map' in next)) return setEvent((s) => ({ ...s, project: next.project }))
        const key = next.map ? next.map.id + ':' + next.map.version : ''
        if (source.current?.key !== key) source.current = next.map && { key, read: nativeSource(next.map.id) }
        setEvent(next)
      }),
    []
  )
  useEffect(() => () => void leave(), [])
  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'o') {
        e.preventDefault()
        open()
      }
      if (e.key === 'Escape') document.querySelector<HTMLButtonElement>('.dialog [title="Close"]')?.click()
    }
    window.addEventListener('keydown', keys)
    return () => window.removeEventListener('keydown', keys)
  }, [])
  // Replace the map with each new version of its file. One that cannot be read leaves the last one open.
  function watch(handle: Handle, first: File, session: Session) {
    let { version } = session
    let left = false
    const stop = follow(handle, first, async (file) => {
      try {
        const next = await preview(file)
        if (left) return
        version++
        source.current = { key: session.id + ':' + version, read: next.query }
        const map = { ...next.session, id: session.id, follows: true, version, updated: Date.now() }
        setEvent(({ project }) => ({ map, project }))
      } catch (e) {
        if (!left) fail(Error('The new version could not be read. ' + (e as Error).message))
      }
    })
    return () => {
      left = true
      stop()
    }
  }
  async function load(from: File | Handle) {
    const token = ++generation.current
    setEvent((s) => ({ ...s, loading: true, error: undefined }))
    try {
      const file = 'getFile' in from ? await from.getFile() : from
      if (isProject(file.name)) return await attach(from, file, token)
      const result = await preview(file)
      if (token !== generation.current) return
      // A plan that was opened before its map stays with it.
      const keep = !!project && baseOf(project.name) === baseOf(file.name)
      const unfollowKept = unfollowProject.current
      if (keep) unfollowProject.current = undefined
      leave()
      if (keep) unfollowProject.current = unfollowKept
      source.current = { key: result.session.id + ':1', read: result.query }
      const follows = 'getFile' in from
      setEvent({ map: { ...result.session, follows }, project: keep ? project : undefined })
      if (follows) unfollow.current = watch(from, file, result.session)
    } catch (e) {
      if (token === generation.current) fail(e)
    }
  }
  // A map may come together with its project file.
  async function loadAll(items: (File | Handle)[]) {
    const maps: typeof items = []
    const plans: typeof items = []
    for (const item of items) {
      const { name } = 'getFile' in item ? await item.getFile() : item
      ;(isProject(name) ? plans : maps).push(item)
    }
    if (maps.length > 1 || plans.length > 1) return fail(Error('Open one map at a time.'))
    for (const item of [...maps, ...plans]) await load(item)
  }
  // Show a project file with the open map, or on its own when there is none.
  async function attach(from: File | Handle, file: File, token: number) {
    const project = await readProject(file)
    let session: Session | undefined
    if (!source.current) {
      const none = JSON.stringify({ version: 1, project: baseOf(file.name) || 'project', nodes: [], edges: [] })
      const result = await preview(new File([none], file.name))
      source.current = { key: result.session.id + ':1', read: result.query }
      session = result.session
    }
    if (token !== generation.current) return
    unfollowProject.current?.()
    setEvent(({ map }) => ({ map: session ?? map, project }))
    if (!('getFile' in from)) return
    unfollowProject.current = follow(from, file, async (file) => {
      const next = await readProject(file).catch((error: Error) => ({ ...project, error: error.message }))
      setEvent((s) => ({ ...s, project: next }))
    })
  }
  const theme = (
    <button
      title={dark ? 'Light theme' : 'Dark theme'}
      onClick={() => {
        setDark(!dark)
        try {
          localStorage.setItem('theme', dark ? 'light' : 'dark')
        } catch {
          /* Preferences are optional. */
        }
      }}
    >
      {dark ? <Sun /> : <Moon />}
    </button>
  )
  return (
    <div
      className={'app ' + (dark ? 'dark' : 'light')}
      onDragOver={(e) => {
        e.preventDefault()
        setDrag(true)
      }}
      onDragLeave={(e) => {
        if (!e.relatedTarget) setDrag(false)
      }}
      onDrop={(e) => {
        e.preventDefault()
        setDrag(false)
        const files = [...e.dataTransfer.files]
        // The desktop app finds the project file of a map itself.
        if (desktop && files.length)
          return void desktop.drop(files.find((file) => !isProject(file.name)) ?? files[0])
        const handles = [...e.dataTransfer.items].map(dropped)
        void Promise.all(handles).then((found) => loadAll(files.map((file, i) => found[i] ?? file)))
      }}
    >
      <input
        type="file"
        ref={input}
        multiple
        hidden
        onChange={(e) => {
          void loadAll([...(e.target.files ?? [])])
          e.target.value = ''
        }}
      />
      {map && source.current ? (
        <Workspace
          key={map.id}
          session={map}
          source={source.current.read}
          project={project}
          open={open}
          close={close}
          fail={fail}
          theme={theme}
        />
      ) : (
        <Landing open={open} theme={theme} />
      )}
      {drag && <div className="drag">Drop a map or a project file to open</div>}
      {(loading || error) && (
        <div className="toast" role="alert">
          {error ? <AlertTriangle /> : <CheckCircle2 />}
          {error || 'Opening map…'}
          {error && map ? ' Your previous map is still active.' : ''}
          {error && (
            <button title="Dismiss" onClick={() => setEvent((s) => ({ ...s, error: undefined }))}>
              <X />
            </button>
          )}
        </div>
      )}
    </div>
  )
}
