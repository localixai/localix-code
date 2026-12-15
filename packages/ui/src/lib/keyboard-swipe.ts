/**
 * A swipe down over the chat's conversation puts the on-screen keyboard away, as a phone's chat
 * apps do: the person reading back up through the chat wants the screen, not the keys. The field
 * typed in loses its focus (the system hides the keyboard for it); its text stays. Only a swipe
 * mostly down that starts over the chat (not its composer) counts, and only once per touch; the conversation
 * scrolls under the finger as before, since the listeners are passive and never stop it.
 */
import { useEffect } from 'react'

import type { Spot } from './hold.ts'

/** How far down a finger moves before the keyboard goes: past a tap's wobble and a slow drift. */
export const AWAY_DOWN_PX = 24

/** Whether a finger's path from `start` to `now` is a swipe down that puts the keyboard away. */
export function putsKeyboardAway(start: Spot, now: Spot): boolean {
  const dy = now.y - start.y
  return dy >= AWAY_DOWN_PX && dy >= 2 * Math.abs(now.x - start.x)
}

/** Where a swipe that puts the keyboard away starts: the chat's screen, not its composer. */
const CHAT = '.lx-session'
const COMPOSER = '.lx-dock'

/** Whether a touch that starts on `target` is over the conversation. */
const overChat = (target: EventTarget | null): boolean =>
  target instanceof Element && target.closest(CHAT) !== null && target.closest(COMPOSER) === null

/** The field the keyboard is up for, when a field holds the focus. */
function typing(): HTMLElement | null {
  const active = document.activeElement
  if (!(active instanceof HTMLElement)) return null
  return active.matches('input, textarea, [contenteditable="true"], [contenteditable=""]')
    ? active
    : null
}

/**
 * Puts the keyboard away when a swipe down crosses the chat's screen (its conversation, or the
 * empty chat's welcome) while a field has the keyboard up. One pair of passive listeners for the
 * page while a chat's screen is shown.
 */
export function useKeyboardSwipe(): void {
  useEffect(() => {
    let start: Spot | null = null
    const begin = (event: TouchEvent): void => {
      const touch = event.touches[0]
      const one = event.touches.length === 1 && touch && overChat(event.target)
      start = one ? { x: touch.clientX, y: touch.clientY } : null
    }
    const move = (event: TouchEvent): void => {
      const touch = event.touches[0]
      if (!start || !touch || !putsKeyboardAway(start, { x: touch.clientX, y: touch.clientY }))
        return
      start = null
      typing()?.blur()
    }
    document.addEventListener('touchstart', begin, { passive: true })
    document.addEventListener('touchmove', move, { passive: true })
    return () => {
      document.removeEventListener('touchstart', begin)
      document.removeEventListener('touchmove', move)
    }
  }, [])
}
