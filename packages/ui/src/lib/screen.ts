/**
 * The two things the workspace reads of the screen, each in this one place: its width picks the
 * layout (`phone` under 40rem, else the window's, which narrows as `panes.ts` says), and the
 * pointer picks sizes and gestures (a finger: 44px targets, menus as bottom sheets, nothing on
 * hover). A big tablet under a finger keeps the window's layout at a finger's sizes. Both are
 * read as the page first draws, so the first frame is already the right one.
 */
import { useSyncExternalStore } from 'react'

/** The window narrower than this is a phone's: one thing at a time, the side as a drawer. */
const PHONE_QUERY = '(max-width: 39.99rem)'
/** The main pointer is a finger. */
export const COARSE_QUERY = '(pointer: coarse)'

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

/** Whether the workspace is laid out for a phone. */
export const usePhone = (): boolean => useMedia(PHONE_QUERY)

/** Whether the main pointer is a finger. */
export const useCoarse = (): boolean => useMedia(COARSE_QUERY)
