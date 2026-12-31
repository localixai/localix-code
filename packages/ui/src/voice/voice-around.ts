/**
 * A composer's voice and what stands around its field: a question that takes the field's place ends
 * it, with what was heard kept in the message; and a small window over another app (`Small`) knows of it, and
 * has it listen for as long as the key that calls the window is held. A message that is being spoken as the person goes to
 * another window goes on there (`recording.ts`).
 */
import type { RefObject } from 'react'
import { useEffect, useRef } from 'react'

import { useSlots } from '../slots.tsx'
import type { Dictate } from './dictation.ts'
import { recordsHere, recordsOff, useRecordsOn } from './recording.ts'

export function useVoiceAround(voice: Dictate, covered: boolean, session: string): void {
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
    if (held) now.current.start()
    // Also where the microphone has not opened by then: nothing listens on after the key.
    else if (was.current) now.current.finish()
    was.current = held
  }, [held])
  useGoesAlong(now, covered, session)
}

/** A message that is being spoken goes on in the window the person is at. One the key is held for ends with the key. */
function useGoesAlong(now: RefObject<Dictate>, covered: boolean, session: string): void {
  const held = useSlots().small?.held === true
  const { phase, dictation } = now.current
  const listens = phase === 'listening' && !held && !dictation.now().alone
  useEffect(() => (listens ? recordsHere(now.current) : undefined), [now, listens])
  /** It was begun for the one in another window, which ends once this one listens. */
  const takes = useRef<(() => boolean) | null>(null)
  useEffect(() => {
    if (phase === 'listening' && takes.current?.() === false) now.current.finish()
    if (phase !== 'opening') takes.current = null
  }, [phase, now])
  const due = useRecordsOn(session)
  useEffect(() => {
    if (due === null || covered) return
    recordsOff()
    if (!due.current()) return
    if (now.current.phase === 'listening') {
      due.accept()
      return
    }
    takes.current = due.accept
    if (now.current.phase === 'idle') now.current.start()
  }, [now, due, covered])
}
