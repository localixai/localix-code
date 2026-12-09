/**
 * Whether the welcome shows: once per product, after the page first reached localixd (a product
 * still being set up shows its setup, which is the welcome's step zero), and only where the host
 * named its product. Seen is a page flag kept by localixd (`welcome-seen.<product>`), so every
 * copy of a product on the machine shows it once, and it waits for the daemon's answer, so it
 * never shows for a moment before the flag is known.
 */
import type { Phase } from '@localix-code/contracts'
import { useState } from 'react'

import { usePageFlag } from '../flags.tsx'
import type { Product } from './products.ts'

/** The flag that marks a product's welcome seen. */
export function welcomeFlag(here: Product | undefined): string {
  return `welcome-seen.${here ?? 'none'}`
}

/** Whether a chat shows the welcome; never where the host shows it over its window (`own`). */
export function shouldWelcome(
  here: Product | undefined,
  phase: Phase,
  seen: { readonly on: boolean; readonly known: boolean },
  own = false,
): boolean {
  return !own && here !== undefined && phase === 'ready' && seen.known && !seen.on
}

/** Whether to show it now, and how to say it was seen. */
export function useWelcome(
  here: Product | undefined,
  phase: Phase,
  own = false,
): { readonly show: boolean; readonly done: () => void } {
  const seen = usePageFlag(welcomeFlag(here))
  // Once finished it stays gone in this page, whatever the flag reads back.
  const [finished, setFinished] = useState(false)
  const show = !finished && shouldWelcome(here, phase, seen, own)
  const done = (): void => {
    seen.set(true)
    setFinished(true)
  }
  return { show, done }
}
