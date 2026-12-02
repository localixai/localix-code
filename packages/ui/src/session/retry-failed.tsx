/**
 * Retry, once, under a reply that failed: while the chat's last item is a notice that holds the
 * message the agent did not take and no turn runs or asks, one quiet button sends that message
 * again as a new prompt. The new message then follows the notice, so the button goes with it.
 */
import type { Item, PromptPart, SessionId } from '@localix-code/contracts'
import { promptKey } from '@localix-code/contracts'

import { useHost } from '../host.tsx'
import { Icon } from '../icons/icon.tsx'

/** The message to send again: the last item's, when it is a notice that holds one. */
export function retryOf(items: readonly Item[]): readonly PromptPart[] | null {
  const last = items.at(-1)
  return last && 'retry' in last ? last.retry : null
}

export function RetryFailed(props: {
  readonly session: SessionId
  readonly items: readonly Item[]
  readonly idle: boolean
}) {
  const host = useHost()
  const parts = props.idle ? retryOf(props.items) : null
  if (!parts || parts.length === 0) return null
  const retry = () => {
    const key = promptKey(crypto.randomUUID())
    if (key) host.post({ type: 'prompt.retry', session: props.session, key })
  }
  return (
    <div className="lx-retry">
      <button type="button" className="lx-ghost-button" onClick={retry}>
        <Icon name="retry" size={12} />
        Retry
      </button>
    </div>
  )
}
