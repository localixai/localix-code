/** Ends a voice that nobody ends: by a pause, or as nobody speaks (`utterance.ts` says when). */
import { useEffect, useRef } from 'react'

import type { Dictate } from './dictation.ts'
import type { Pace } from './utterance.ts'
import { Utterance } from './utterance.ts'
import { textOf } from './words.ts'

export function usePause(
  { dictation, phase, finish, cancel }: Dictate,
  on: boolean,
  pace?: Pace,
): void {
  const acts = useRef({ finish, cancel })
  acts.current = { finish, cancel }
  useEffect(() => {
    if (!on || phase !== 'listening') return undefined
    const utterance = new Utterance(Date.now(), pace)
    let timer: ReturnType<typeof setTimeout> | undefined
    const waits = () => {
      clearTimeout(timer)
      const { does, within } = utterance.due(Date.now())
      timer = setTimeout(
        () => {
          // Louder since, it is not over.
          if (utterance.due(Date.now()).within > 0) waits()
          else if (does === 'done') acts.current.finish()
          else acts.current.cancel()
        },
        // Never at once: the words told last are drawn first.
        Math.max(within, 1),
      )
    }
    const hears = () => {
      const { words, done } = dictation.now()
      utterance.heard(textOf(words), Date.now())
      utterance.told(done)
      waits()
    }
    const stops = [
      dictation.subscribe(hears),
      dictation.onLoud((level) => utterance.loud(level, Date.now())),
    ]
    hears()
    return () => {
      clearTimeout(timer)
      for (const stop of stops) stop()
    }
  }, [on, phase, dictation, pace])
}
