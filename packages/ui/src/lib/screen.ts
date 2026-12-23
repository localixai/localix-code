/**
 * The two things the workspace reads of the screen, each in this one place: its width picks the
 * layout (`phone` under 40rem, else the window's, which narrows as `panes.ts` says), and the
 * pointer picks sizes and gestures (a finger: 44px targets, menus as bottom sheets, nothing on
 * hover). A big tablet under a finger keeps the window's layout at a finger's sizes. Both are
 * read as the page first draws, so the first frame is already the right one.
 */
import { useSyncExternalStore } from 'react'

/** The window narrower than 40rem (640px) is laid out for a phone: one thing at a time, the side
 *  as a drawer. Unfolded foldables and tablets (>= 40rem) keep the two-pane split layout at
 *  finger-friendly sizes via `COARSE_QUERY`. */
export const PHONE_QUERY = '(max-width: 39.99rem)'
/** The main pointer is a finger. */
export const COARSE_QUERY = '(pointer: coarse)'
/** A finger's screen up to a small tablet's: phones, unfolded foldables, small tablets. */
const COMPACT_TOUCH_QUERY = '(pointer: coarse) and (max-width: 63.99rem)'

/** Whether `query` matches now; false where the page has no media to ask (a test, a server). */
export function matches(query: string): boolean {
  return typeof matchMedia === 'function' && matchMedia(query).matches
}

function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (changed) => {
      if (typeof matchMedia !== 'function') return () => undefined
      const list = matchMedia(query)
      list.addEventListener('change', changed)
      return () => list.removeEventListener('change', changed)
    },
    () => matches(query),
    () => false,
  )
}

/** Whether the person asked for less motion, now. */
export const reducedMotion = (): boolean => matches('(prefers-reduced-motion: reduce)')

/** Whether the workspace is laid out for a phone now, for what decides outside a component. */
export const isPhone = (): boolean => matches(PHONE_QUERY)

/** Whether the workspace is laid out for a phone. */
export const usePhone = (): boolean => useMedia(PHONE_QUERY)

/** Whether the page has the window's look (`data-look='window'`), which only a host that is a
 *  window of its own sets (the Web and its shells), and is no frame in another app's window
 *  (`data-frame`), whose width is a panel's and says nothing of the screen; set once, as the page
 *  starts. */
const windowLook = (): boolean => {
  if (typeof document === 'undefined') return false
  const { look, frame } = document.documentElement.dataset
  return look === 'window' && frame === undefined
}

/** Whether the page is a phone's window: the window's look under 40rem. An editor's or a side
 *  panel's page (VS Code's, Chrome's), however narrow, keeps its chat as it is: what a phone's
 *  chat leaves out (the field's keys, the mode's name, the tips) stays there. */
export const usePhoneWindow = (): boolean => usePhone() && windowLook()

/** Whether the main pointer is a finger. */
export const useCoarse = (): boolean => useMedia(COARSE_QUERY)

/** Whether the screen is a finger's and no wider than a small tablet. */
export const useCompactTouch = (): boolean => useMedia(COMPACT_TOUCH_QUERY)
