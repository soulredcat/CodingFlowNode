import { useState, type ReactNode } from 'react'
import { FolderOpen, LockKeyhole, FileJson, X, Info, FileBox, ArrowUpRight, HardDrive } from 'lucide-react'
import { canFollow } from '../../domain/follow'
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

export function Landing({ open, theme }: { open: () => void; theme: ReactNode }) {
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
