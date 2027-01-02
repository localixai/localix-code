/**
 * Whether the welcome shows: once per product, after the page first reached localixd (a product
 * still being set up shows its setup, which is the welcome's step zero), and only where the host
 * named its product. Seen is a page flag kept by localixd (`welcome-seen.<product>`), so every
 * copy of a product on the machine shows it once, and it waits for the daemon's answer, so it
 * never shows for a moment before the flag is known.
 */
import type { Phase } from '@localix-code/contracts'
import { useState } from 'react'

import { goThroughAgain, useAgain } from '../first-run/again.ts'
import { usePageFlag } from '../flags.tsx'
import type { Product, Welcomed } from './products.ts'

/** The flag that marks a product's welcome seen. */
export function welcomeFlag(here: Product | undefined): string {
  return `welcome-seen.${here ?? 'none'}`
}

/** Whether a chat shows the welcome. */
export function shouldWelcome(
  here: Welcomed | undefined,
  phase: Phase,
  seen: { readonly on: boolean; readonly known: boolean },
): boolean {
  return here !== undefined && phase === 'ready' && seen.known && !seen.on
}

/** Whether to show it now, and how to say it was seen. */
export function useWelcome(
  here: Welcomed | undefined,
  phase: Phase,
): { readonly show: boolean; readonly again: boolean; readonly done: () => void } {
  const seen = usePageFlag(welcomeFlag(here))
  // Once finished it stays gone in this page, whatever the flag reads back.
  const [finished, setFinished] = useState(false)
  const again = useAgain()
  const show = (again && here !== undefined) || (!finished && shouldWelcome(here, phase, seen))
  const done = (): void => {
    goThroughAgain(false)
    seen.set(true)
    setFinished(true)
  }
  return { show, again, done }
}
