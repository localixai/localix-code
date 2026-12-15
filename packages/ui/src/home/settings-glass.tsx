/**
 * The window's transparency in Settings (docs/ui.md "Glass"): Low, Standard, High or Off, shown
 * only where the window is told it has glass (`data-glass`); in a browser there is none to set.
 */
import { DEFAULTS, GLASS_LEVELS, setPreference, usePreferences } from '../lib/preferences.ts'
import type { Preferences } from '../lib/preferences.ts'
import { useTold } from '../lib/told.ts'
import { Choice } from './settings-controls.tsx'

const WORDS = { low: 'Low', standard: 'Standard', high: 'High', off: 'Off' } as const

export function Transparency() {
  const glass = useTold('glass')
  const prefs = usePreferences()
  if (!glass) return null
  return (
    <Choice
      title="Transparency"
      note="How much of the desktop shows through the window; Off is solid."
      value={prefs.glass}
      initial={DEFAULTS.glass}
      choices={GLASS_LEVELS.map((each) => [each, WORDS[each]] as const)}
      set={(value) => setPreference('glass', value as Preferences['glass'])}
    />
  )
}
