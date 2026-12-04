/**
 * A new chat's first prompt while it starts, or why it did not, in the middle of the chat as every
 * empty and waiting place is said: one quiet line, the failure's reason with a Retry. Nothing when
 * no prompt is starting or failed.
 */
import { ShimmerText } from '../motion/shimmer-text.tsx'
import type { FirstPrompt } from './use-first-prompt.ts'

export function LaunchState({ first }: { readonly first: FirstPrompt }) {
  if (first.waiting) {
    return (
      <div className="lx-draft-body lx-draft-waiting" aria-busy="true">
        <p className="lx-quiet lx-starting" role="status">
          <ShimmerText>Starting the chat…</ShimmerText>
        </p>
      </div>
    )
  }
  if (!first.error) return null
  return (
    <div className="lx-draft-body lx-draft-waiting">
      <p className="lx-quiet lx-launch-failed" role="alert">
        <span className="lx-launch-reason">{first.error}</span>
        <button type="button" className="lx-link-button" onClick={first.retry}>
          Retry
        </button>
      </p>
    </div>
  )
}
