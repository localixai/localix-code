/**
 * The core's `notify` effect (a refused request, a question for a chat no page shows) as an event
 * of the center: an error or a warning is a failure with "Open", which reveals the chat on the
 * session it is about; a question (the info level) is an attention event, shown only while a
 * chat is on screen, since the badge says it while none is.
 */
import type { SessionId } from '@localix-code/contracts'
import type { AttentionEvent, SettledEvent } from '@localix-code/core'

import type { NativeCenter } from './center.ts'

const OPEN = [{ id: 'open', label: 'Open' }] as const

type Level = 'info' | 'warning' | 'error'

/** One event for the core's words: the same words about the same session are the same event. */
const EVENTS: {
  readonly [L in Level]: (id: string, text: string) => SettledEvent | AttentionEvent
} = {
  info: (id, text) => ({
    kind: 'attention',
    id,
    title: text,
    detail: null,
    count: 1,
    actions: OPEN,
  }),
  warning: (id, text) => ({
    kind: 'failed',
    level: 'warning',
    id,
    title: text,
    detail: null,
    actions: OPEN,
  }),
  error: (id, text) => ({
    kind: 'failed',
    level: 'error',
    id,
    title: text,
    detail: null,
    actions: OPEN,
  }),
}

export function notifyEffect(
  center: NativeCenter,
  visible: () => boolean,
  open: (session: SessionId | null) => void,
): (level: Level, text: string, session: SessionId | null) => void {
  return (level, text, session) => {
    if (level === 'info' && !visible()) return
    const event = EVENTS[level](`${level}:${session ?? ''}:${text}`, text)
    void center.show(event).then((picked) => {
      if (picked === 'open') open(session)
    })
  }
}
