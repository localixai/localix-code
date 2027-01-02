/**
 * Settings, Small Window: the one switch of the window over other apps (`small-window/switch.ts`), on until the person says otherwise and
 * this device's; a section only where the host has one. While it is on: the side of the screen its
 * shelf is at, its shortcuts, which Keyboard alone shows and changes, and whether the shelf is always there. What else there is to set is the chat's own.
 */
import { SettingsSection } from '@localix-code/ui-kit'

import { DEFAULTS, setPreference, usePreferences } from '../lib/preferences.ts'
import type { ShelfPlace } from '../lib/screen-edge.ts'
import { SHELF_PLACES } from '../lib/screen-edge.ts'
import { switchSmallWindow, useSmallWindow } from '../small-window/switch.ts'
import { Row, SwitchRow } from '../controls/setting-rows.tsx'
import { askKeys } from '../workspace/settings-at.ts'
import { Choice } from './settings-controls.tsx'

/** What Keyboard's search finds its shortcuts by: the group they stand in. */
const KEYS = 'small window'

const PLACE_NOTE = 'Where the shelf is. Drag it along that side, or to another one.'
const NOTCH_NOTE = 'Where the shelf is. On a screen with no notch it hangs at the top.'

const PLACE_WORDS: { readonly [P in ShelfPlace]: string } = {
  right: 'Right',
  left: 'Left',
  top: 'Top',
  bottom: 'Bottom',
  notch: 'Notch',
}

export function SmallWindowSection() {
  const on = useSmallWindow()
  const { smallCorner, smallEdge, smallFull } = usePreferences()
  if (on === null) return null
  return (
    <SettingsSection>
      <SwitchRow name="Small window" on={on} toggle={() => switchSmallWindow(!on)} />
      {on ? (
        <>
          <Choice
            title="Side of the screen"
            note={smallEdge === 'notch' ? NOTCH_NOTE : PLACE_NOTE}
            value={smallEdge}
            initial={DEFAULTS.smallEdge}
            choices={SHELF_PLACES.map((place) => [place, PLACE_WORDS[place]] as const)}
            set={(place) => setPreference('smallEdge', place as ShelfPlace)}
          />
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
