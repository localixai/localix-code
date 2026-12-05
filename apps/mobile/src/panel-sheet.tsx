/**
 * The phone's frame for the ui's panels (`Slots.panel`: usage, agents, the chats, the model
 * picker): a sheet from the bottom that opens to half the screen and rises to the whole of it
 * with a swipe up, as a phone's own sheets do; a swipe down lowers it, then shuts it, and so do
 * its close button and the system's Back.
 */
import type { HostPanel } from '@localix-code/ui'

import { MobileDrawer } from './kit/shared/ui/mobile-drawer.tsx'

/** Half the screen, then all of it. */
const STOPS: readonly number[] = [0.55, 1]

export function PanelSheet({ open, title, close, body }: HostPanel) {
  return (
    <MobileDrawer
      open={open}
      onOpenChange={(next) => (next ? undefined : close())}
      title={title}
      showHeader={false}
      snapPoints={STOPS}
    >
      <div className="phone-panel min-h-0 flex-1 overflow-y-auto">{body}</div>
    </MobileDrawer>
  )
}
