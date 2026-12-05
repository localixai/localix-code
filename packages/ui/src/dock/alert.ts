/**
 * What is said over the composer, whatever said it: a tone, a glyph, the words (and dim words
 * after them), the one action recommended for it, and whether it can be hidden. Each source makes
 * one (`alerts.ts`: a failed reply, a chat that did not start, a plan limit near), deciding its
 * words and its action; the line draws them all alike (`alert-line.tsx`), one at a time.
 */
import type { IconName } from '../lib/icon-names.ts'

/** An offer of what to do next (a sign-in), a warning, or an error. */
export type AlertTone = 'offer' | 'warning' | 'error'

interface AlertAction {
  readonly label: string
  readonly run: () => void
}

export interface Alert {
  readonly tone: AlertTone
  readonly icon: IconName
  readonly text: string
  /** Said dim after the words (when a limit resets). */
  readonly aside: string | null
  /** The action recommended for it, at the line's end. */
  readonly action: AlertAction | null
  /** Hides it until what it says changes; null when it stays while true. */
  readonly hide: (() => void) | null
}
