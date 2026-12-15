/**
 * Where Open in Localix Code puts an address (TERM-136): the drawn workspace's own, as a page tab
 * of the work session in front, while its platform shows pages. The link's ask (`link-leave.tsx`)
 * is a root of its own, outside the workspace's tree, so the workspace says here that it can take
 * one; with none drawn, or none that shows pages, the ask offers the browser alone.
 */
import { useEffect, useRef } from 'react'

import { uuid } from '../lib/prompt-key.ts'

let inside: ((url: string) => void) | null = null

/** The way to open an address inside the window, or null where none can. */
export const openInside = (): ((url: string) => void) | null => inside

/** A new page's id, unique in the window, made where `crypto.randomUUID` is not offered too. */
export const newPageId = (): string => `page-${uuid()}`

/** `open` takes the addresses Open in Localix Code gives, for as long as the caller is drawn and
 *  `open` is given; the latest one drawn wins. */
export function useOpenInside(open: ((url: string) => void) | null): void {
  const latest = useRef(open)
  latest.current = open
  const able = open !== null
  useEffect(() => {
    if (!able) return undefined
    const mine = (url: string) => latest.current?.(url)
    inside = mine
    return () => {
      if (inside === mine) inside = null
    }
  }, [able])
}
