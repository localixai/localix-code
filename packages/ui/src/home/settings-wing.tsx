/**
 * Settings, Small Window: the one switch of the window over other apps (`wing/wing-on.ts`), on until the person says otherwise and
 * this device's; a section only where the host has one. While it is on: its shortcuts, which Keyboard alone shows and changes,
 * and the shelf of the sessions that it folds to. What else there is to set is the chat's own.
 */
import { SettingsSection } from '@localix-code/ui-kit'

import { DEFAULTS, setPreference, usePreferences } from '../lib/preferences.ts'
import type { Edge } from '../shelf/shelf-item.ts'
import { EDGES } from '../shelf/shelf-item.ts'
import { switchWing, useWing } from '../wing/wing-on.ts'
import { Row, SwitchRow } from './daemon-rows.tsx'
import { askKeys } from './settings-at.ts'
import { Choice } from './settings-controls.tsx'

/** What Keyboard's search finds its shortcuts by: the group they stand in. */
const KEYS = 'small window'

const EDGE_WORDS: { readonly [E in Edge]: string } = {
  right: 'Right',
  left: 'Left',
  top: 'Top',
  bottom: 'Bottom',
}

export function WingSection() {
  const on = useWing()
  const { smallCorner, smallEdge, smallFull } = usePreferences()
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
            name="Always show the shelf"
            detail="Your sessions at the edge of the screen. Off, it comes only while one works or asks."
            on={smallCorner}
            toggle={() => setPreference('smallCorner', !smallCorner)}
          />
          <Choice
            title="Edge of the screen"
            note="You can drag the shelf there, too."
            value={smallEdge}
            initial={DEFAULTS.smallEdge}
            choices={EDGES.map((edge) => [edge, EDGE_WORDS[edge]] as const)}
            set={(edge) => setPreference('smallEdge', edge as Edge)}
          />
        </>
      ) : null}
    </SettingsSection>
  )
}
