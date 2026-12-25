/**
 * The composer's place while a subagent's own work is on the screen. A subagent takes no messages,
 * so there is no field: the same frame, one line tall, says where the person's words go and leads
 * there, back in the chat with the caret in its field; and at its end, where the chat's own Stop
 * is, the Stop of this subagent alone. Who it is and how it stands is the page's head
 * (`session/subagents/subagent-layer.tsx`).
 */
import type { SubagentView } from '@localix-code/contracts'

import { useComposerNow } from '../composer/composer-handle.tsx'
import { SendButton } from '../composer/send-button.tsx'
import { subagentName } from '../lib/subagents.ts'
import { useStopSubagent } from '../session/subagents/subagent-card.tsx'
import { useSubagents } from '../session/subagents/subagents-context.tsx'

export function SubagentFoot({ subagent }: { readonly subagent: SubagentView }) {
  const subagents = useSubagents()
  const composer = useComposerNow()
  const stop = useStopSubagent(subagent)
  const write = (): void => {
    composer()?.write()
    subagents.close()
  }
  return (
    <div className="lx-subagent-foot">
      <button type="button" className="lx-subagent-write" onClick={write}>
        Write in the chat…
      </button>
      {stop ? (
        <SendButton
          stop
          ready={false}
          queues={false}
          sent={0}
          press={stop}
          stops={`Stop ${subagentName(subagent)}`}
        />
      ) : null}
    </div>
  )
}
