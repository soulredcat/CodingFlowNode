import { Check, Copy, FolderOpen } from 'lucide-react'
import { useState } from 'react'
import type { MapState } from '../../domain/useMap'

const instructions = `This project is planned with the codingflownode tools.
- Call project_start before you work, and read what the last session left for you.
- Take work with task_claim and read project_context for the task before you change code.
- Report with task_report. Add evidence such as test results and commits.
- Record goals, decisions, rules, issues and lasting knowledge with project_save.
- Call project_end before you stop.`

function Snippet({ title, text, fail }: { title: string; text: string; fail: (e: unknown) => void }) {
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
