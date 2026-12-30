/**
 * A composer's voice and what stands around its field: a question that takes the field's place ends
 * it, with what was heard kept in the message; and a small window over another app (`Small`) knows of it, and
 * has it listen for as long as the key that calls the window is held.
 */
import { useEffect, useRef } from 'react'

import { useSlots } from '../slots.tsx'
import type { Dictate } from './dictation.ts'
import { putToRest } from './rests.ts'

export function useVoiceAround(voice: Dictate, covered: boolean): void {
  const { small } = useSlots()
  const now = useRef(voice)
  now.current = voice
  const speaks = voice.phase !== 'idle'
  const heard = small?.heard
  useEffect(() => {
    if (!speaks || heard === undefined) return undefined
    heard(now.current)
    return () => heard(null)
  }, [speaks, heard])
  useEffect(() => {
    if (covered) now.current.keep()
  }, [covered])
  const held = small?.held === true && !covered
  const was = useRef(false)
  useEffect(() => {
    if (held) {
      putToRest(false)
      now.current.start()
    }
    // Also where the microphone has not opened by then: nothing listens on after the key.
    else if (was.current) now.current.finish()
    was.current = held
  }, [held])
}
