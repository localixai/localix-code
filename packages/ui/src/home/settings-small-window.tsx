/**
 * Settings, Small Window: the one switch of the window over other apps (`small-window/switch.ts`), on until the person says otherwise and
 * this device's; a section only where the host has one. While it is on: the side of the screen its
 * shelf is at, its shortcuts, which Keyboard alone shows and changes, and whether the shelf is always there. What else there is to set is the chat's own.
 */
import { SettingsRow, SettingsSection } from '@localix-code/ui-kit'

import { setPreference, usePreferences } from '../lib/preferences.ts'
import { PLACE_SAYS, ShelfPlaces } from '../small-window/shelf-places.tsx'
import { switchSmallWindow, useSmallWindow } from '../small-window/switch.ts'
import { Row, SwitchRow } from '../controls/setting-rows.tsx'
import { askKeys } from '../workspace/settings-at.ts'

/** What Keyboard's search finds its shortcuts by: the group they stand in. */
const KEYS = 'small window'

export function SmallWindowSection() {
  const on = useSmallWindow()
  const { smallCorner, smallEdge, smallFull } = usePreferences()
  if (on === null) return null
  return (
    <SettingsSection>
      <SwitchRow name="Small window" on={on} toggle={() => switchSmallWindow(!on)} />
      {on ? (
        <>
          <SettingsRow label="Where the shelf is" hint={PLACE_SAYS[smallEdge]} wide="under">
            <ShelfPlaces />
          </SettingsRow>
          <Row name="Shortcuts" open={() => askKeys(KEYS)} />
          <SwitchRow
            name="Shortcuts over full screen"
            detail="Turn off to leave the keys to a game or an app in full screen."
            on={smallFull}
            toggle={() => setPreference('smallFull', !smallFull)}
          />
          <SwitchRow
            name="Always show the shelf"
            detail="Your sessions at the edge of the screen. Off, it comes only while one works or asks."
            on={smallCorner}
            toggle={() => setPreference('smallCorner', !smallCorner)}
          />
        </>
      ) : null}
    </SettingsSection>
  )
}
