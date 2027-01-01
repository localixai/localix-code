/**
 * Where the keys go while a question stands: to the question itself, so it is answered with no
 * hand off the keyboard. A question takes them as it comes unless the person types somewhere; the
 * key that goes to the chat, and the window over other apps as it is given the keys, put them
 * there. Return says yes and Escape no to one that is answered by two buttons.
 */
import type { KeyboardEvent, RefObject } from 'react'
import { useEffect, useRef, useSyncExternalStore } from 'react'

import { typingIn } from '../lib/caret.ts'

/** The questions as they are drawn: an agent's, and one that is answered in its own chat. */
export const ASKED = '.lx-ask, .lx-asked-there'

/** Puts the keys on the question that stands in `root`; false, there is none. */
export function focusAsked(root: ParentNode | null | undefined): boolean {
  const asked = root?.querySelector<HTMLElement>(ASKED)
  if (!asked) return false
  // Already there, on one of its answers maybe: that stays the one Return gives.
  if (!asked.contains(document.activeElement)) asked.focus({ preventScroll: true })
  return true
}

interface YesNo<T> {
  readonly ref: RefObject<T | null>
  readonly tabIndex: -1
  readonly onKeyDown: (event: KeyboardEvent) => void
}

/** The keys of a question of two buttons, on its root. */
export function useYesNoKeys<T extends HTMLElement>(yes: () => void, no: () => void): YesNo<T> {
  const ref = useRef<T>(null)
  useEffect(() => {
    if (!typingIn(document.activeElement)) ref.current?.focus({ preventScroll: true })
  }, [])
  const acts: Readonly<Record<string, () => void>> = { Enter: yes, Escape: no }
  return {
    ref,
    tabIndex: -1,
    onKeyDown: (event) => {
      const act = acts[event.key]
      const plain = !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey
      const own = event.target instanceof HTMLElement && event.target.closest('button') !== null
      // Return on a button is that button's.
      if (act === undefined || !plain || event.repeat || (own && event.key === 'Enter')) return
      event.preventDefault()
      event.stopPropagation()
      act()
    },
  }
}

const followFocus = (heard: () => void): (() => void) => {
  window.addEventListener('focus', heard)
  window.addEventListener('blur', heard)
  return () => {
    window.removeEventListener('focus', heard)
    window.removeEventListener('blur', heard)
  }
}

/** Whether the keys come to this window at all: one that has come up over another app has none. */
export const useHasKeys = (): boolean =>
  useSyncExternalStore(followFocus, () => document.hasFocus())
