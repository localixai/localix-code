/**
 * A swipe down over the chat's conversation puts the on-screen keyboard away, as a phone's chat
 * apps do: the person reading back up through the chat wants the screen, not the keys. The field
 * typed in loses its focus (the system hides the keyboard for it); its text stays. Only a swipe
 * mostly down that starts over the chat (not its composer) counts, and only once per touch; the conversation
 * scrolls under the finger as before, since the listeners are passive and never stop it. When the
 * system puts the keyboard away itself (Back, the keyboard's own key), the field lets go of its
 * focus too, so the screen reads as it does after a swipe (a new chat's start rows come back).
 */
import { useEffect } from 'react'

import { touchFirst } from './caret.ts'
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

/** How much taller the page gets as an on-screen keyboard goes: more than a bar or a banner. */
export const KEYBOARD_PX = 120

interface Size {
  readonly width: number
  readonly height: number
}

/**
 * Tells, from the page's sizes as they change, when the on-screen keyboard went away while a
 * field types: the page grew back, at the same width, by a keyboard's height over the shortest it
 * was. A turn of the phone starts the count again.
 */
export class KeyboardWatch {
  private low: Size | null = null

  /** Whether `size`, heard while a field types (`typed`), is the keyboard gone; told once per
   *  keyboard. */
  seen(size: Size, typed: boolean): boolean {
    const low = this.low
    if (!typed || low === null || low.width !== size.width || size.height < low.height) {
      this.low = typed ? size : null
      return false
    }
    if (size.height - low.height < KEYBOARD_PX) return false
    this.low = null
    return true
  }
}

/** Delay before trusting a viewport resize as a genuine keyboard dismissal on Android/Fold. */
const KEYBOARD_SETTLE_MS = 180

/** Whether the visual viewport still reports a soft keyboard inset open. */
function visualKeyboardOpen(): boolean {
  const viewport = window.visualViewport
  if (!viewport) return false
  return Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop) > 40
}

/**
 * Puts the keyboard away when a swipe down crosses the chat's screen (its conversation, or the
 * empty chat's welcome) while a field has the keyboard up, and lets the field go only after a
 * settled keyboard hide (never mid-IME composition or during transient toolbar resizes).
 */
export function useKeyboardSwipe(): void {
  useEffect(() => {
    let start: Spot | null = null
    let composing = false
    let settle: ReturnType<typeof setTimeout> | undefined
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
    const onComposeStart = (): void => {
      composing = true
      if (settle !== undefined) {
        clearTimeout(settle)
        settle = undefined
      }
    }
    const onComposeEnd = (): void => {
      composing = false
    }
    // The page is as tall as the screen less the keyboard: grown back and settled, the keyboard is gone.
    const watch = new KeyboardWatch()
    const resized = (): void => {
      const size = { width: innerWidth, height: innerHeight }
      if (!watch.seen(size, touchFirst() && typing() !== null)) return
      if (composing || visualKeyboardOpen()) return
      if (settle !== undefined) clearTimeout(settle)
      settle = setTimeout(() => {
        settle = undefined
        if (!composing && !visualKeyboardOpen()) typing()?.blur()
      }, KEYBOARD_SETTLE_MS)
    }
    document.addEventListener('touchstart', begin, { passive: true })
    document.addEventListener('touchmove', move, { passive: true })
    document.addEventListener('compositionstart', onComposeStart, true)
    document.addEventListener('compositionend', onComposeEnd, true)
    addEventListener('resize', resized)
    return () => {
      if (settle !== undefined) clearTimeout(settle)
      document.removeEventListener('touchstart', begin)
      document.removeEventListener('touchmove', move)
      document.removeEventListener('compositionstart', onComposeStart, true)
      document.removeEventListener('compositionend', onComposeEnd, true)
      removeEventListener('resize', resized)
    }
  }, [])
}
