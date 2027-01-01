/**
 * The way into the small window at the side's foot, right of the account: a press opens it over the app the person was in,
 * with the chat that is open here. Nothing where the host has none (`wing-on.ts`).
 */
import { IconButton } from '../controls/button.tsx'
import { withKeys } from '../workspace/keys.ts'
import { openWing, useWing } from './wing-on.ts'

const OPEN = 'Open in Small Window'

export function WingButton() {
  const on = useWing()
  if (on === null) return null
  return (
    <IconButton
      icon="small-window"
      label={OPEN}
      title={on ? withKeys(OPEN, 'open-small') : OPEN}
      onClick={openWing}
    />
  )
}
