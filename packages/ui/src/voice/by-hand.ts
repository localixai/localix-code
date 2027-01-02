/**
 * The keys of who speaks over a question, whose card has keys of its own: for as long as somebody speaks, Return and Escape
 * are the voice's. They end it or drop it, and answer nothing. Another editor beside it keeps its own, and so does a dialog
 * that stands over it.
 */
import { useEffect, useRef } from 'react'

import { typingIn } from '../lib/caret.ts'
import { dialogOver } from '../lib/dialog-over.ts'
import type { Dictate } from './dictation.ts'

/** Whether a key pressed there is pressed at `place`, or nowhere that would have another use for it. */
const isHere = ({ target, defaultPrevented }: KeyboardEvent, place: Element | null): boolean =>
  !defaultPrevented &&
  !dialogOver(place ?? document.body) &&
  (!typingIn(target) || (target instanceof Node && place?.contains(target) === true))

/** `place`: what the voice is spoken over, its question or its step. */
export function useByHand(voice: Dictate, covered: boolean, place: Element | null): void {
  const now = useRef(voice)
  now.current = voice
  const isHeard = covered && voice.phase !== 'idle'
  const at = useRef(place)
  at.current = place
  useEffect(() => {
    if (!isHeard) return undefined
    const pressed = (event: KeyboardEvent) => {
      if (!isHere(event, at.current) || !now.current.key(event)) return
      event.preventDefault()
      event.stopPropagation()
    }
    // Before the card.
    document.addEventListener('keydown', pressed, true)
    return () => document.removeEventListener('keydown', pressed, true)
  }, [isHeard])
}
