/**
 * The keys of who speaks over a question, whose card has keys of its own: for as long as somebody speaks, Return and Escape
 * are the voice's. They end it or drop it, and answer nothing.
 */
import { useEffect, useRef } from 'react'

import type { Dictate } from './dictation.ts'

export function useByHand(voice: Dictate, covered: boolean): void {
  const now = useRef(voice)
  now.current = voice
  const isHeard = covered && voice.phase !== 'idle'
  useEffect(() => {
    if (!isHeard) return undefined
    const pressed = (event: KeyboardEvent) => {
      if (!now.current.key(event)) return
      event.preventDefault()
      event.stopPropagation()
    }
    // Before the card.
    document.addEventListener('keydown', pressed, true)
    return () => document.removeEventListener('keydown', pressed, true)
  }, [isHeard])
}
