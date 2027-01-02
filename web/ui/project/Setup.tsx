import { Check, Copy, FolderOpen } from 'lucide-react'
import { useState } from 'react'
import { charterText } from '../../../desktop/bridge/project/charter.mjs'
import type { MapState } from '../../domain/useMap'

const instructions = `This project is planned with the codingflownode tools.
- Call project_start before you work. Follow its next step, and stay within the goals, limits and rules.
- Save what the owner asks for as a request, in their exact words, before you work on it.
- Take work with task_claim. It returns everything recorded about the task, also what failed before.
- Report with task_report: steps, evidence such as test results and commits, and notes about what you tried,
  found out or need an answer to. Nothing counts as done without passed evidence.
- When a gate has a command, run the line that task_claim gives you for it. Only that result counts.
- Rules, gates, limits and the owner's own words stay as they are. If one of them is wrong, save a proposal.
- Record problems as issues with their cause and fix, and decisions with their reason, with project_save.
- Call project_end before you stop.

These rules hold in every project. Rules of this project can add to them, and nobody loosens them.
${charterText()}`

// Paths can hold spaces.
const quote = (word: string) => (/^[\w@%+=:,./-]+$/.test(word) ? word : "'" + word.replaceAll("'", "'\\''") + "'")

export function Snippet({ title, text, fail }: { title: string; text: string; fail: (e: unknown) => void }) {
  const [copied, setCopied] = useState(false)
  return (
    <div className="snippet">
      <div className="row">
        <h3>{title}</h3>
        <button
          className="bordered"
          onClick={() =>
            void navigator.clipboard.writeText(text).then(() => {
              setCopied(true)
              setTimeout(() => setCopied(false), 1500)
            }, fail)
          }
        >
          {copied ? <Check /> : <Copy />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <pre>{text}</pre>
    </div>
  )
}

export function Setup({ m, open, fail }: { m: MapState; open: () => void; fail: (e: unknown) => void }) {
  const { file } = m.work
  const name = file?.name ?? m.session.name.replace(/\.\w+$/, '') + '.project.json'
  const command = file?.setup ?? {
    command: 'node',
    args: ['/opt/CodingFlowNode/resources/bin/cfn-mcp', '/path/to/' + name],
  }
  return (
    <div className="setup">
      <Snippet
        title="1. Add the tools to the MCP settings of your agents"
        text={JSON.stringify({ mcpServers: { codingflownode: command } }, null, 2)}
        fail={fail}
      />
      <Snippet title="2. Put this into AGENTS.md or CLAUDE.md" text={instructions} fail={fail} />
      <Snippet
        title="3. Optional: print the direction in a hook at the start of a session"
        text={[command.command, ...command.args, '--brief'].map(quote).join(' ')}
        fail={fail}
      />
      <Snippet
        title="For you: decide about proposals and gates, in your own terminal"
        text={[command.command, ...command.args, '--review'].map(quote).join(' ')}
        fail={fail}
      />
      <p>
        All agents write to <b>{name}</b>
        {file?.setup ? ', next to the map. This page follows the file.' : '.'}
      </p>
      {!file?.setup && (
        <button className="primary" onClick={open}>
          <FolderOpen />
          Open a project file
        </button>
      )}
    </div>
  )
}
