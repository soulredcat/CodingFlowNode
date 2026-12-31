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
import { nativeSource, type SessionEvent, type Source } from '../../domain/model'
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
              or drop a <b>{desktop ? '.cfn' : '.json'}</b> file here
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
        <FileBox />
        Desktop · .cfn
      </h3>
      <p>
        Convert a version 1 JSON map or a SCIP index outside the source repository. Copy just the resulting map to
        the destination computer.
      </p>
      <code>cfn-pack input.json project.cfn</code>
      <h3>
        <FileJson />
        Browser · .json
      </h3>
      <p>
        Preview a small UTF-8 JSON map with a version, project name, nodes and edges. Limit 10 MiB, 10,000 nodes
        and 50,000 edges.
      </p>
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
  const source = useRef<Source | null>(null)
  const generation = useRef(0)
  const { map, error, loading } = event
  const open = () => (desktop ? void desktop.open() : input.current?.click())
  const close = () => {
    generation.current++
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
        source.current = next.map ? nativeSource(next.map.id) : null
        setEvent(next)
      }),
    []
  )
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
  async function load(file?: File) {
    if (!file) return
    if (desktop) return desktop.drop(file)
    const token = ++generation.current
    setEvent((s) => ({ ...s, loading: true, error: undefined }))
    try {
      const result = await preview(file)
      if (token !== generation.current) return
      source.current = result.query
      setEvent({ map: result.session })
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
        void load(e.dataTransfer.files[0])
      }}
    >
      <input
        type="file"
        ref={input}
        hidden
        onChange={(e) => {
          void load(e.target.files?.[0])
          e.target.value = ''
        }}
      />
      {map && source.current ? (
        <Workspace
          key={map.id}
          session={map}
          source={source.current}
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
