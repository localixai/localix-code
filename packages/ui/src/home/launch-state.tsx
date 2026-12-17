/**
 * A new chat's first prompt while it starts: the chat's log at its places, as the kit's skeleton
 * (`session/opening-log.tsx`), the chat taking its place as it comes; never a sentence in the
 * middle. Why one did not start is said over the composer, with its Retry (`dock/alerts.ts`).
 */
import { OpeningLog } from '../session/opening-log.tsx'
import { MachineWait } from './machine-wait.tsx'

export function LaunchState() {
  return (
    <div className="lx-draft-body" aria-busy="true" aria-label="Starting the chat">
      <MachineWait>
        <OpeningLog />
      </MachineWait>
    </div>
  )
}
