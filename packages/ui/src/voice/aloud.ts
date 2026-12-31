/**
 * A call speaks in the window that received the answer. Its player outlives that window's composer on a handoff:
 * the other window can silence the very same answer, and listens for a message only once the player has finished.
 */
import type { Item, VoiceView } from '@localix-code/contracts'
import { useEffect, useRef } from 'react'

import { listenTo } from '../composer/signals.ts'
import type { UiHost } from '../host.tsx'
import { useHost } from '../host.tsx'
import { preferences } from '../lib/preferences.ts'
import { newPromptKey } from '../lib/prompt-key.ts'
import { useSlots } from '../slots.tsx'
import { answeredIn } from '../spot/spot-face.ts'
import { aloud, languageOf } from './aloud-words.ts'
import type { Call } from './call.ts'
import { callNow, quiet, speaking } from './call.ts'
import { openPlayer } from './player.ts'
import { useVoice } from './voice-context.tsx'
import type { Fell } from './voice-ends.ts'
import { sayEnd } from './voice-ends.ts'

/** Whether the computer can speak now. */
export const canSpeak = (view: VoiceView | null | undefined): boolean =>
  view?.speech?.state.at === 'ready'

/** The last samples can come after the person has gone to the other window. `falls`: it could not be said, or be heard here. */
function say(
  host: UiHost,
  text: string,
  languages: readonly string[],
  falls: (why: Fell) => void,
): void {
  if (text === '') return
  const id = newPromptKey()
  const player = openPlayer((isHeard) => {
    if (isHeard) release()
    else falls('unsaid')
    quiet(id)
  })
  const unlisten = listenTo(host, {
    voice: (signal) => {
      if (signal.id !== id) return
      const { said } = signal
      if (said.at === 'spoke') player.piece(said.data)
      else if (said.at === 'spoken') {
        if (said.failed) falls('unsaid')
        player.last()
      }
    },
  })
  const stop = speaking(id, () => {
    release()
    player.stop()
    host.post({ type: 'voice.hush', id })
  })
  // If that window actually closes, the new one must not wait for samples that will never come.
  const leaving = () => quiet(id)
  globalThis.addEventListener('pagehide', leaving)
  function release(): void {
    globalThis.removeEventListener('pagehide', leaving)
    unlisten()
    stop()
  }
  host.post({
    type: 'voice.say',
    id,
    text,
    speaker: preferences().answersBy,
    language: languageOf(text, languages),
  })
}

/** Says each answer of a call's session as it is whole. */
export function useAnswersAloud(at: {
  readonly call: Call | null
  readonly items: readonly Item[]
  readonly busy: boolean
  readonly taken: boolean
  /** The turn that ended was stopped: what there is of its answer is not what the person wants to hear. */
  readonly halted: boolean
}): { readonly speaks: boolean; readonly hush: () => void } {
  const { call, items, busy, taken, halted } = at
  const host = useHost()
  const view = useVoice()?.view
  const falls = useSlots().small?.fell ?? sayEnd
  const id = call?.speech
  const hush = () => {
    if (id) quiet(id)
  }
  const wasBusy = useRef(false)
  useEffect(() => {
    const done = wasBusy.current && !busy
    wasBusy.current = busy
    if (!call || callNow() !== call) return
    if (busy || taken || call.held || call.silent) hush()
    else if (done && !halted && !id && canSpeak(view))
      say(host, aloud(answeredIn(items) ?? ''), view?.languages ?? [], falls)
  })
  return { speaks: Boolean(id), hush }
}
