/**
 * The way between this window and the small window (docs/ui.md "Over other apps"): one chat in two shapes. Coming
 * back to this window, the person has the chat here that they were at in the small window, which goes into its
 * place; its key, pressed here, takes the chat that is open out into it. A chat they have chosen here on
 * the way (a notice, the Dock's menu) is what they came for, and stays.
 */
import type { SessionId } from '@localix-code/contracts'

import type { PageStore } from '../page/store.ts'
import { chatOf } from '../workspace/route.ts'
import { chatPlace } from './chat-place.ts'
import { openSmallWindow } from './switch.ts'
import type { SmallWindowPort } from './port.ts'
import { hearsSmallWindow } from './port.ts'

export interface Goes {
  /** Shows that chat here, in its project; null, a new one. */
  readonly goes: (session: SessionId | null, folder: string) => void
  readonly front?: EventTarget
  readonly place?: typeof chatPlace
  readonly later?: (run: () => void) => void
}

/** The chat may first have to be drawn: its place is looked for so many times, about as many frames. */
const LOOKS = 24
const FRAME_MS = 16

/** Follows both ways, until the returned call. */
export function followSmallWindowWay(
  store: PageStore,
  small: SmallWindowPort,
  at: Goes,
): () => void {
  const { goes, front = globalThis, place = chatPlace } = at
  const { later = (run) => void setTimeout(() => run(), FRAME_MS) } = at
  const now = (): string | null => chatOf(store.snapshot().route)
  /** What was open here as they went. */
  let left = now()
  const leaves = () => {
    left = now()
  }
  /** The small window goes to the chat's field, and the keys are in that. */
  const lands = (looks: number) => {
    const field = place()
    if (field === null && looks > 0) return later(() => lands(looks - 1))
    small.lands(field)
    if (field !== null) store.host.signal({ type: 'focus' })
  }
  front.addEventListener('blur', leaves)
  const stop = small.hear(
    hearsSmallWindow({
      folds: openSmallWindow,
      home: ({ session, folder }) => {
        const isElsewhere = now() !== left && now() !== session
        if (!isElsewhere && now() !== session) goes(session, folder)
        left = now()
        if (isElsewhere) small.lands(null)
        else lands(LOOKS)
      },
    }),
  )
  return () => {
    front.removeEventListener('blur', leaves)
    stop()
  }
}
