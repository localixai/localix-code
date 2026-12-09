/**
 * Whether the welcome shows: once per product, after the page first reached localixd (a product
 * still being set up shows its setup, which is the welcome's step zero), and only where the host
 * named its product. Seen is kept as a page flag (a host that saves its page keeps it there) and
 * in the page origin's storage, which outlives a page whose host saves nothing (a new chat panel
 * of the app, a reopened side panel), so neither a reload nor a new window shows it again.
 */
import type { Phase } from '@localix-code/contracts'
import { useState } from 'react'

import { useHost } from '../host.tsx'
import type { Product } from './products.ts'

export const WELCOME_FLAG = 'welcome-seen'

/** The origin's storage, where there is one; a page without it keeps the flag alone. */
function stored(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    // A page whose storage is switched off says so by throwing: the page flag is all there is.
    return null
  }
}

const KEY = `localix-code.${WELCOME_FLAG}`

/** Whether a chat shows the welcome; never where the host shows it over its window (`own`). */
export function shouldWelcome(
  here: Product | undefined,
  phase: Phase,
  read: (key: string) => boolean,
  own = false,
): boolean {
  return !own && here !== undefined && phase === 'ready' && !read(WELCOME_FLAG)
}

/** Whether to show it now, and how to say it was seen. */
export function useWelcome(
  here: Product | undefined,
  phase: Phase,
  own = false,
): { readonly show: boolean; readonly done: () => void } {
  const host = useHost()
  // Once finished it stays gone in this page, whatever the flag reads back.
  const [finished, setFinished] = useState(false)
  const read = (key: string): boolean => host.readFlag(key) || stored()?.getItem(KEY) === '1'
  const show = !finished && shouldWelcome(here, phase, read, own)
  const done = (): void => {
    host.writeFlag(WELCOME_FLAG, true)
    stored()?.setItem(KEY, '1')
    setFinished(true)
  }
  return { show, done }
}
