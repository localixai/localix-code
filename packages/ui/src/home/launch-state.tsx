/**
 * A new chat's first prompt while it starts, in the middle of the chat as every empty and waiting
 * place is said: one quiet line. Why one did not start is said over the composer, with its Retry
 * (`dock/alerts.ts`).
 */
import { ShimmerText } from '../motion/shimmer-text.tsx'

export function LaunchState() {
  return (
    <div className="lx-draft-body lx-draft-waiting" aria-busy="true">
      <p className="lx-quiet lx-starting" role="status">
        <ShimmerText>Starting the chat…</ShimmerText>
      </p>
    </div>
  )
}
