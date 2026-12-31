import { Ban, Check, Lock, MessageCircleQuestion } from 'lucide-react'
import { charter } from '../../../desktop/bridge/project/charter.mjs'
import { isGranted } from '../../../desktop/bridge/project/bounds.mjs'
import type { Entry } from '../../domain/work'

const columns = [
  { title: 'Allowed', items: charter.may, tone: 'mint', Icon: Check },
  { title: 'Ask the owner first', items: charter.ask, tone: 'amber', Icon: MessageCircleQuestion },
  { title: 'Never', items: charter.never, tone: 'rose', Icon: Ban },
]
// What holds for every agent, before the rules of this project.
export const Charter = () => (
  <section className="charter" aria-label="Fixed rules">
    <h2>
      <Lock /> Fixed rules
    </h2>
    <p>They hold for every agent in every project. Nobody can change them in the project file.</p>
    <div>
      {columns.map(({ title, items, tone, Icon }) => (
        <section key={title} data-tone={tone} aria-label={title}>
          <h3>{title}</h3>
          <ul>
            {items.map((item) => (
              <li key={item}>
                <Icon />
                {item}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  </section>
)

const meanings: Record<string, string> = {
  must: 'Every agent has to work like this.',
  should: 'Agents work like this unless something speaks against it.',
  may: 'The owner allows this.',
  ask: 'Agents need the word of the owner for each task here.',
  never: 'No agent works here. The tools refuse tasks that name something in this area.',
}
export function RuleMeaning({ entry }: { entry: Entry }) {
  if (!isGranted(entry))
    return (
      <p className="verdict" data-tone="amber">
        Does not count yet. The owner has to confirm it with cfn-mcp --review.
      </p>
    )
  // Without an area there is nothing that the tools could compare with a task.
  const told = !entry.nodes?.length && ['ask', 'never'].includes(entry.level!)
  return (
    <p className="meaning">
      {told
        ? entry.level === 'ask'
          ? 'Agents ask the owner before they do this.'
          : 'No agent does this.'
        : meanings[entry.level!]}
    </p>
  )
}
