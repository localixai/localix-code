/**
 * What is said over the composer, whatever said it: a tone, a glyph, the words (and dim words
 * after them), the one action recommended for it, and whether it can be hidden. Each source makes
 * one (`alerts.ts`: a failed reply, a chat that did not start, a plan limit near, a tip), deciding its
 * words and its action; the line draws them all alike (`alert-line.tsx`), one at a time.
 */
import type { IconName } from '../lib/icon-names.ts'

/** A tip (said when nothing else is), an offer of what to do next (a sign-in), a warning, or an error. */
export type AlertTone = 'tip' | 'offer' | 'warning' | 'error'

/** Something done here, or a web page opened in the person's browser. */
type AlertAction =
  | { readonly label: string; readonly run: () => void }
  | { readonly label: string; readonly href: string }

export interface Alert {
  readonly tone: AlertTone
  /** None for a tip: its words say what it is, and a glyph would only repeat them. */
  readonly icon: IconName | null
  readonly text: string
  /** Said dim after the words (when a limit resets). */
  readonly aside: string | null
  /** The action recommended for it, at the line's end. */
  readonly action: AlertAction | null
  /** Hides it until what it says changes; null when it stays while true. */
  readonly hide: (() => void) | null
}
