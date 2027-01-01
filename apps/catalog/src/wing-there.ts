/** Localix Wing in a frame, on and with every leave of the system's, its shell a stand-in that does nothing. */
import { setWing } from '@localix-code/ui'

import { setPreference } from '@localix-code/ui/catalog'

const none = () => undefined

export function wingIsThere(): void {
  setPreference('wing', true)
  setWing({
    there: () => Promise.resolve({ reads: true, sees: true }),
    hear: () => none,
    on: none,
    full: none,
    open: none,
    from: none,
    lands: none,
    look: none,
    allow: none,
    mayHear: () => Promise.resolve(true),
    now: none,
  })
}
