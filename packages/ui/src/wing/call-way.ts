/**
 * A call goes with the person between Localix Code's window and Localix Wing's (docs/ui.md "Localix Wing"): it is offered to
 * Wing as they leave for another app, and taken back with the chat as they return. Wing's side is `spot/spot-call-way.ts`.
 */
import { sessionId } from '@localix-code/contracts'

import type { PageStore } from '../page/store.ts'
import type { Handed } from '../voice/call.ts'
import { giveCall, hearCalls, takeCall } from '../voice/call.ts'
import { NEW_CHAT_DRAFT } from '../workspace/new-work.ts'
import { chatOf } from '../workspace/route.ts'
import { wingOn } from './wing-on.ts'

/** Told that they are back, the window has the keys by then. */
const BACK_MS = 2000

interface At {
  readonly front?: EventTarget
  readonly isFront?: () => boolean
}

export function followCallWay(
  store: PageStore,
  { front = globalThis, isFront = () => document.hasFocus() }: At = {},
): () => void {
  const chat = (): string | null => chatOf(store.snapshot().route)
  /** One that came home before this window had the keys: of several windows it is the one that gets them. */
  let coming: { readonly handed: Handed; readonly at: number } | null = null
  const takes = ({ call, chat: at }: Handed) => {
    coming = null
    const session = sessionId(at ?? chat() ?? NEW_CHAT_DRAFT)
    if (session !== null) takeCall({ ...call, session })
  }
  const leaves = () => {
    if (wingOn()) giveCall('away', chat())
  }
  const comes = () => {
    if (coming !== null && Date.now() - coming.at < BACK_MS) takes(coming.handed)
    coming = null
  }
  const stop = hearCalls('home', (handed) => {
    if (isFront()) takes(handed)
    else coming = { handed, at: Date.now() }
  })
  front.addEventListener('blur', leaves)
  front.addEventListener('focus', comes)
  return () => {
    stop()
    front.removeEventListener('blur', leaves)
    front.removeEventListener('focus', comes)
  }
}
