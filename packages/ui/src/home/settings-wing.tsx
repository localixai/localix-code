/**
 * Settings, Small Window: the one switch of the window over other apps (`wing/wing-on.ts`), on until the person says otherwise and
 * this device's; a section only where the host has one. While it is on: its shortcuts, which Keyboard alone shows and changes,
 * and its button in the corner. What else there is to set is the chat's own.
 */
import { SettingsSection } from '@localix-code/ui-kit'

import { setPreference, usePreferences } from '../lib/preferences.ts'
import { switchWing, useWing } from '../wing/wing-on.ts'
import { Row, SwitchRow } from './daemon-rows.tsx'
import { askKeys } from './settings-at.ts'

/** What Keyboard's search finds its shortcuts by: the group they stand in. */
const KEYS = 'small window'

export function WingSection() {
  const on = useWing()
  const { smallCorner, smallFull } = usePreferences()
  if (on === null) return null
  return (
    <SettingsSection>
      <SwitchRow
        name="Small window"
        detail="Your chat, over whichever app you are in."
        on={on}
        toggle={() => switchWing(!on)}
      />
      {on ? (
        <>
          <Row name="Shortcuts" open={() => askKeys(KEYS)} />
          <SwitchRow
            name="Shortcuts over full screen"
            detail="Turn off to leave the keys to a game or an app in full screen."
            on={smallFull}
            toggle={() => setPreference('smallFull', !smallFull)}
          />
          <SwitchRow
            name="Button in the corner"
            detail="Stays there while the window is folded. Off, you see only an agent at work."
            on={smallCorner}
            toggle={() => setPreference('smallCorner', !smallCorner)}
          />
        </>
      ) : null}
    </SettingsSection>
  )
}
