/**
 * The way into the small window at the side's foot, right of the account: a press opens it over the app the person was in,
 * with the chat that is open here. Nothing where the host has none (`wing-on.ts`).
 */
import { IconButton } from '../controls/button.tsx'
import { withKeys } from '../workspace/keys.ts'
import { openSmallWindow, useSmallWindow } from './switch.ts'

const OPEN = 'Open in Small Window'

export function SmallWindowButton() {
  const on = useSmallWindow()
  if (on === null) return null
  return (
    <IconButton
      icon="small-window"
      label={OPEN}
      title={on ? withKeys(OPEN, 'open-small') : OPEN}
      onClick={openSmallWindow}
    />
  )
}
