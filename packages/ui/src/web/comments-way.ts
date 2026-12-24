/**
 * Where a page's comments go from the page (TERM-173): sent to the agent as they are, which is said
 * on the page a moment before the mode ends, or to the message they are in, to write more.
 */
import { useEffect, useState } from 'react'

import { useHost } from '../host.tsx'
import type { Sent } from '../lib/message-ways.ts'
import { messageAt, useChatFront } from '../lib/message-ways.ts'
import { usePhoneTabs } from '../lib/phone-tabs.ts'

/** How long the page says the comments went. */
const SAID_MS = 1800

export interface CommentsWay {
  /** How they went, said now; null while there is nothing to say. */
  readonly sent: Sent | null
  readonly send: () => void
  readonly toMessage: () => void
  /** Another element was pressed meanwhile: the mode goes on. */
  readonly goOn: () => void
}

/** `leave` ends the mode, keeping what is written. */
export function useCommentsWay(leave: () => void): CommentsWay {
  const host = useHost()
  const front = useChatFront()
  const tabs = usePhoneTabs()
  const [sent, setSent] = useState<Sent | null>(null)
  useEffect(() => {
    if (sent === null) return undefined
    const timer = setTimeout(() => {
      setSent(null)
      leave()
    }, SAID_MS)
    return () => clearTimeout(timer)
  }, [sent])
  const message = () => messageAt(host.draftKey?.() ?? '')
  const toMessage = () => {
    leave()
    tabs?.chat()
    front?.()
    message()?.show()
  }
  return {
    sent,
    // What cannot go now is shown where it waits, never lost in silence.
    send: () => {
      const how = message()?.send() ?? null
      if (how === null) toMessage()
      else setSent(how)
    },
    toMessage,
    goOn: () => setSent(null),
  }
}
