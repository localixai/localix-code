/**
 * The composer's body while a subagent is opened: a subagent takes no messages, so in the
 * field's place stands what it is doing. Its phase, name, time and steps, and Stop while it
 * works (its task heads its page above); then Write in chat, which goes back to the chat and
 * puts the caret in the field. The way up to the subagent above is the layer's head.
 */
import type { SubagentView } from '@localix-code/contracts'

import { Button } from '../controls/button.tsx'
import { stepCount } from '../lib/agent-tree.ts'
import { PHASES, subagentName, subagentTime } from '../lib/subagents.ts'
import { useClock } from '../motion/use-clock.ts'
import { PhaseMark, StopSubagent } from '../session/subagents/subagent-card.tsx'
import { useSubagentItems, useSubagents } from '../session/subagents/subagents-context.tsx'

export function SubagentPanel({ subagent }: { readonly subagent: SubagentView }) {
  const subagents = useSubagents()
  const face = PHASES[subagent.phase]
  const now = useClock(face.live)
  const steps = stepCount(useSubagentItems(), subagent.id)
  const time = subagentTime(subagent, now)
  return (
    <section className="lx-subagent-panel" aria-label={`Subagent ${subagentName(subagent)}`}>
      <div className="lx-subagent-panel-head">
        <PhaseMark subagent={subagent} />
        <span className="lx-subagent-panel-name">{subagentName(subagent)}</span>
        <span className="lx-subagent-panel-facts">
          {[face.words, time, steps > 0 ? `${steps} ${steps === 1 ? 'step' : 'steps'}` : '']
            .filter(Boolean)
            .join(' · ')}
        </span>
        <StopSubagent subagent={subagent} />
      </div>
      <div className="lx-subagent-panel-foot">
        <span className="lx-subagent-panel-note">A subagent takes no messages</span>
        <Button look="ink" icon="edit" onClick={subagents.close}>
          Write in chat
        </Button>
      </div>
    </section>
  )
}
