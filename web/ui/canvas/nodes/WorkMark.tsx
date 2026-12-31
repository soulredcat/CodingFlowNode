import { Bot, Bug, ListChecks } from 'lucide-react'
import { nameOf } from '../../../../desktop/bridge/project/schema.mjs'
import type { Entry, Mark, Project } from '../../../domain/work'

const holder = (project: Project, task: Entry) => {
  const agent = project.get('agents', task.agent)
  return agent ? nameOf(agent) : task.agent
}

// What a mark stands for, for tooltips and screen readers.
export const describeMark = ({ tasks, issues }: Mark, project: Project) =>
  [
    ...tasks.map((task) => [holder(project, task), nameOf(task)].filter(Boolean).join(': ')),
    ...issues.map((issue) => 'Open ' + issue.kind + ': ' + nameOf(issue)),
  ].join('\n')

// Shows on a card who works there, and whether an issue is open.
export function WorkMark({ mark, project }: { mark: Mark; project: Project }) {
  const agents = new Set(mark.tasks.map((task) => task.status === 'doing' && holder(project, task)).values())
  const [only] = agents
  return (
    <div className="work-mark" title={describeMark(mark, project)}>
      {mark.tasks.length > 0 && (
        <span data-tone="blue">
          {only ? <Bot /> : <ListChecks />}
          {agents.size === 1 && only ? only : mark.tasks.length}
        </span>
      )}
      {mark.issues.length > 0 && (
        <span data-tone="rose">
          <Bug />
          {mark.issues.length}
        </span>
      )}
    </div>
  )
}
