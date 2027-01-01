/**
 * What the person speaks to, a call or a message, goes with them between Localix Code's window and the small window's (docs/ui.md
 * "Over other apps"): it is offered to the small window as they leave for another app, and taken back with the chat as they return. The small window's side is `small-window/spot/spot-call-way.ts`.
 */
import { sessionId } from '@localix-code/contracts'

import type { PageStore } from '../page/store.ts'
import type { Handed } from '../voice/call.ts'
import { hearHanded, withdraw } from '../voice/call.ts'
import { handVoice, isSpokenTo, takeVoice } from '../voice/recording.ts'
import { NEW_CHAT_DRAFT } from '../workspace/new-work.ts'
import { chatOf } from '../workspace/route.ts'
import { comesFrom, smallWindowOn } from './switch.ts'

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
  const takes = (handed: Handed) => {
    coming = null
    const session = sessionId(handed.chat ?? chat() ?? NEW_CHAT_DRAFT)
    if (session === null) return
    const atStart = chat()
    const here = () => isFront() && (chat() === atStart || chat() === session)
    takeVoice(handed, session, here, false)
  }
  // A blur may be followed by a different session before the small window has opened over the next app.
  let leaving: string | null | undefined
  const unwatch = store.subscribe(() => {
    if (leaving === undefined || leaving === chat()) return
    leaving = undefined
    withdraw()
  })
  const leaves = () => {
    if (!smallWindowOn() || !isSpokenTo()) return
    comesFrom()
    leaving = chat()
    handVoice('away', leaving)
  }
  const comes = () => {
    leaving = undefined
    withdraw()
    if (coming !== null && Date.now() - coming.at < BACK_MS) takes(coming.handed)
    coming = null
  }
  const stop = hearHanded('home', (handed) => {
    if (isFront()) takes(handed)
    else coming = { handed, at: Date.now() }
  })
  front.addEventListener('blur', leaves)
  front.addEventListener('focus', comes)
  return () => {
    unwatch()
    stop()
    front.removeEventListener('blur', leaves)
    front.removeEventListener('focus', comes)
  }
}
