import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  FolderOpen,
  LockKeyhole,
  FileJson,
  Moon,
  Sun,
  CheckCircle2,
  X,
  Info,
  FileBox,
  ArrowUpRight,
  AlertTriangle,
  HardDrive,
} from 'lucide-react'
import { nativeSource, type Session, type SessionEvent, type Source } from '../../domain/model'
import { canFollow, dropped, follow, pick, type Handle } from '../../domain/follow'
import { preview } from '../../domain/preview'
import Workspace from '../Workspace'
import { Licenses } from './Licenses'

const desktop = window.desktop
export function Logo() {
  return (
    <div className="logo">
      <svg width="50" height="27" viewBox="0 0 54 26" fill="none" aria-hidden="true">
        <path
          d="M2 13 13 2l11 11-11 11Zm14 0L27 2l11 11-11 11Zm14 0L41 2l11 11-11 11Z"
          stroke="currentColor"
          strokeWidth="2.7"
          strokeLinejoin="round"
        />
      </svg>
      CodingFlowNode
    </div>
  )
}

function Landing({ open, theme }: { open: () => void; theme: ReactNode }) {
  const [help, setHelp] = useState<'files' | 'licenses' | ''>('')
  return (
    <>
      <header>
        <Logo />
        <div className="spacer" />
        <button className="quiet" onClick={() => setHelp('files')}>
          <Info />
          Supported files
        </button>
        <i />
        {theme}
      </header>
      <main className="landing dots">
        <section>
          <svg className="art" viewBox="0 0 480 178" aria-hidden="true" fill="none">
            <defs>
              <linearGradient id="link">
                <stop stopColor="var(--accent)" stopOpacity="0.2" />
                <stop offset=".5" stopColor="var(--accent)" />
                <stop offset="1" stopColor="var(--accent)" stopOpacity=".25" />
              </linearGradient>
            </defs>
            <path
              d="M0 52H136 Q154 52 154 70V74Q154 92 172 92H308Q326 92 326 74V51Q326 33 344 33H480M0 132H113Q131 132 131 114V110Q131 92 149 92H331Q349 92 349 110V116Q349 134 367 134H480"
              stroke="url(#link)"
              strokeWidth="2"
            />
            {[
              [80, 52],
              [56, 132],
              [390, 33],
              [414, 134],
            ].map(([x, y], i) => (
              <g key={x} transform={'translate(' + x + ' ' + y + ')'}>
                <rect x="-35" y="-16" width="70" height="32" rx="8" fill="var(--panel)" stroke="var(--outline)" />
                <circle cx="-20" r="4" fill={i % 2 ? 'var(--accent)' : 'var(--mint)'} />
                <path d="M-9 0H19" stroke="var(--muted)" opacity=".55" strokeLinecap="round" strokeWidth="4" />
              </g>
            ))}
            <rect x="182" y="34" width="116" height="116" rx="29" fill="var(--accent)" opacity=".06" />
            <rect
              x="190"
              y="42"
              width="100"
              height="100"
              rx="24"
              fill="var(--selected)"
              stroke="var(--accent)"
              strokeWidth="1.5"
            />
            <path
              d="m222 76-16 16 16 16m36-32 16 16-16 16m-12-40-12 48"
              stroke="var(--accent)"
              strokeWidth="5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          <h1>Open a code map</h1>
          <p>Explore symbols, trace calls and see what a change could affect.</p>
          <div className="drop">
            <button className="primary" onClick={open}>
              <FolderOpen />
              Open file<kbd>Ctrl O</kbd>
            </button>
            <span>
              or drop a <b>.json</b>
              {desktop && (
                <>
                  {' '}
                  or <b>.cfn</b>
                </>
              )}{' '}
              file here
            </span>
          </div>
          <div className="footnote">
            <HardDrive />
            Processed locally <span>·</span> <LockKeyhole />
            Read only
          </div>
        </section>
      </main>
      <footer>
        <span>
          <FileBox />
          {desktop ? 'Desktop' : 'Browser preview'}
        </span>
        <div className="spacer" />
        <button onClick={() => setHelp('licenses')}>Licenses</button>
        <button onClick={() => setHelp('files')}>
          How to create a map
          <ArrowUpRight />
        </button>
      </footer>
      {help && (
        <div className="shade" onClick={() => setHelp('')}>
          <section
            role="dialog"
            aria-label={help === 'files' ? 'Supported files' : 'Licenses'}
            className="dialog"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="row">
              <h2>{help === 'files' ? 'Supported files' : 'Licenses'}</h2>
              <button autoFocus onClick={() => setHelp('')} title="Close">
                <X />
              </button>
            </div>
            {help === 'files' ? <Files choose={() => (setHelp(''), open())} /> : <Licenses />}
          </section>
        </div>
      )}
    </>
  )
}

function Files({ choose }: { choose: () => void }) {
  return (
    <>
      <h3>
        <FileJson />
        Code map · .json
      </h3>
      <p>
        A UTF-8 file with a version, project name, nodes and edges.
        {(desktop || canFollow()) &&
          ' The map follows the file, so it changes when a script or a coding agent writes a new version.'}
        {!desktop && ' The browser preview opens up to 10 MiB, 10,000 nodes and 50,000 edges.'}
      </p>
      <h3>
        <FileBox />
        Desktop app · .cfn and .scip
      </h3>
      <p>A packed map opens at once at any size. The desktop app also reads SCIP indexes. Pack a map with:</p>
      <code>cfn-pack input.json project.cfn</code>
      <button className="primary" onClick={choose}>
        Choose a file
      </button>
    </>
  )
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
  const { map, error, loading } = event
  const open = () => {
    if (desktop) void desktop.open()
    else if (canFollow())
      void pick()
        .then((handle) => handle && load(handle))
        .catch(fail)
    else input.current?.click()
  }
  const leave = () => {
    unfollow.current?.()
    unfollow.current = undefined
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
        const key = next.map ? next.map.id + ':' + next.map.version : ''
        if (source.current?.key !== key) source.current = next.map && { key, read: nativeSource(next.map.id) }
        setEvent(next)
      }),
    []
  )
  useEffect(() => () => unfollow.current?.(), [])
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
        setEvent({ map: { ...next.session, id: session.id, follows: true, version, updated: Date.now() } })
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
      const result = await preview(file)
      if (token !== generation.current) return
      leave()
      source.current = { key: result.session.id + ':1', read: result.query }
      const follows = 'getFile' in from
      setEvent({ map: { ...result.session, follows } })
      if (follows) unfollow.current = watch(from, file, result.session)
    } catch (e) {
      if (token === generation.current) fail(e)
    }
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
        if (e.dataTransfer.files.length !== 1) return fail(Error('Drop one map at a time.'))
        const file = e.dataTransfer.files[0]
        if (desktop) return void desktop.drop(file)
        void dropped(e.dataTransfer.items[0]).then((handle) => load(handle ?? file))
      }}
    >
      <input
        type="file"
        ref={input}
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0]
          if (file) void load(file)
          e.target.value = ''
        }}
      />
      {map && source.current ? (
        <Workspace
          key={map.id}
          session={map}
          source={source.current.read}
          open={open}
          close={close}
          fail={fail}
          theme={theme}
        />
      ) : (
        <Landing open={open} theme={theme} />
      )}
      {drag && <div className="drag">Drop your map to open</div>}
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
