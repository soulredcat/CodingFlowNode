import { Ban, Check, Lock, LockOpen, MessageCircleQuestion, ShieldBan } from 'lucide-react'
import { charter } from '../../../desktop/bridge/project/charter.mjs'
import { isGranted } from '../../../desktop/bridge/project/bounds.mjs'
import type { ProjectSource } from '../../domain/model'
import type { Entry } from '../../domain/work'

const columns = [
  { title: 'Allowed', items: charter.may, tone: 'mint', Icon: Check },
  { title: 'Ask the owner first', items: charter.ask, tone: 'amber', Icon: MessageCircleQuestion },
  { title: 'Never', items: charter.never, tone: 'rose', Icon: Ban },
]
// Whether the computer itself keeps agents from changing CodingFlowNode. In a browser nobody can tell.
function Protection({ locked }: { locked: boolean }) {
  return (
    <p className="protection" data-tone={locked ? 'mint' : 'amber'}>
      {locked ? <Lock /> : <LockOpen />}
      {locked
        ? 'Locked on this computer. Changing it takes the administrator password.'
        : 'Not locked on this computer: programs of your account can change this copy. Install the package to lock it.'}
    </p>
  )
}

// What holds for every agent, before the rules of this project.
export const Charter = ({ engine }: { engine: ProjectSource['engine'] }) => (
  <section className="charter" aria-label="Fixed rules">
    <h2>
      <Lock /> Fixed rules
    </h2>
    <p>They hold for every agent in every project. Nobody can change them in the project file.</p>
    <section className="absolute" data-tone="rose" aria-label="Absolute">
      <h3>Absolute: no agent changes CodingFlowNode</h3>
      <ul>
        {charter.absolute.map((item) => (
          <li key={item}>
            <ShieldBan />
            {item}
          </li>
        ))}
      </ul>
      {engine && <Protection locked={engine.locked} />}
    </section>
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
