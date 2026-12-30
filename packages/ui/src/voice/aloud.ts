/**
 * Answers heard on a call: as the agent has answered, the beginning of it is said by the voice the person chose, worked out by the
 * computer they are connected to (`voice.say`). Any text may be said the same way, as a sample in Settings. One is heard at a
 * time in a window; a new one, a stop, a call on hold or its end silences it.
 */
import type { Item, VoiceView } from '@localix-code/contracts'
import { useCallback, useEffect, useRef, useState } from 'react'

import { listenTo } from '../composer/signals.ts'
import { useHost } from '../host.tsx'
import { preferences, usePreferences } from '../lib/preferences.ts'
import { newPromptKey } from '../lib/prompt-key.ts'
import { answeredIn } from '../spot/spot-face.ts'
import { aloud, languageOf } from './aloud-words.ts'
import type { Call } from './call.ts'
import type { Player } from './player.ts'
import { openPlayer } from './player.ts'
import { useVoice } from './voice-context.tsx'

/** Whether the computer can speak now. */
export const canSpeak = (view: VoiceView | null | undefined): boolean =>
  view?.speech?.state.at === 'ready'

export interface Speaks {
  /** Something is being said. */
  readonly speaks: boolean
  readonly say: (text: string) => void
  readonly hush: () => void
}

interface Now {
  readonly id: string
  readonly player: Player
}

/** Says texts in this window, by the voice that is chosen as each begins. */
export function useSpeaks(): Speaks {
  const host = useHost()
  const languages = useVoice()?.view.languages
  const now = useRef<Now | null>(null)
  const [speaks, setSpeaks] = useState(false)
  const hush = useCallback((): void => {
    const { current } = now
    if (current === null) return
    now.current = null
    current.player.stop()
    host.post({ type: 'voice.hush', id: current.id })
    setSpeaks(false)
  }, [host])
  const say = useCallback(
    (text: string): void => {
      const speaker = preferences().answersBy
      if (text === '' || speaker === 'off') return
      hush()
      const id = newPromptKey()
      const player = openPlayer(() => {
        if (now.current?.id !== id) return
        now.current = null
        setSpeaks(false)
      })
      now.current = { id, player }
      setSpeaks(true)
      host.post({
        type: 'voice.say',
        id,
        text,
        speaker,
        language: languageOf(text, languages ?? []),
      })
    },
    [host, hush, languages],
  )
  useEffect(
    () =>
      listenTo(host, {
        voice: ({ id, said }) => {
          const { current } = now
          if (current === null || current.id !== id) return
          if (said.at === 'spoke') current.player.piece(said.data)
          else if (said.at === 'spoken') current.player.last()
        },
      }),
    [host],
  )
  useEffect(() => hush, [hush])
  return { speaks, say, hush }
}

/** Says each answer of a call's session as it is whole. */
export function useAnswersAloud(at: {
  readonly call: Call | null
  readonly items: readonly Item[]
  /** The agent is at work. */
  readonly busy: boolean
  /** The person speaks or writes: they are not talked over. */
  readonly taken: boolean
}): Pick<Speaks, 'speaks' | 'hush'> {
  const { call, items, busy, taken } = at
  const { speaks, say, hush } = useSpeaks()
  const can = canSpeak(useVoice()?.view)
  const { answersBy } = usePreferences()
  const isHeard = can && call !== null && !call.held && call.silent !== true && answersBy !== 'off'
  // Only what was answered on this call, and once: the turn is over where it was not a moment ago.
  const wasBusy = useRef(false)
  useEffect(() => {
    const isDone = wasBusy.current && !busy
    wasBusy.current = busy
    if (busy) hush()
    else if (isDone && isHeard && !taken) say(aloud(answeredIn(items) ?? ''))
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [busy])
  useEffect(() => {
    if (!isHeard || taken) hush()
  }, [isHeard, taken, hush])
  return { speaks, hush }
}
