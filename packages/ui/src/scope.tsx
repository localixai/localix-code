/**
 * What every part of the ui reads from around it: the host, what it can do, the place, its
 * slots, the agents, the page's flags, the file icon theme and the person's reduced motion. The
 * chat (`App`) stands in it, and so does any part of the ui a host draws outside the chat (a
 * workspace's side with the session and terminal lists), so the two read one host and one state.
 * The page's one toaster stands in the first scope drawn (`toast/toaster.tsx`).
 */
import type { ViewState } from '@localix-code/contracts'
import { MotionConfig } from 'motion/react'
import type { ReactNode } from 'react'

import { AbilitiesProvider } from './abilities.tsx'
import { AgentsProvider } from './agents-context.tsx'
import { IconThemeProvider } from './controls/file-icon.tsx'
import { FlagsProvider } from './flags.tsx'
import type { Place, UiHost } from './host.tsx'
import { HostProvider, PlaceProvider } from './host.tsx'
import { placeOptions } from './lib/session-facts.ts'
import type { Slots } from './slots.tsx'
import { SlotsProvider } from './slots.tsx'
import { Toasts } from './toast/toaster.tsx'

export interface UiScopeProps {
  readonly state: ViewState
  readonly host: UiHost
  readonly place: Place
  readonly slots?: Slots
  readonly children: ReactNode
}

export function UiScope({ state, host, place, slots = {}, children }: UiScopeProps) {
  const draftModel = placeOptions(state.draft.options).model
  return (
    <MotionConfig reducedMotion="user">
      <HostProvider value={host}>
        <AbilitiesProvider value={state.host}>
          <PlaceProvider value={place}>
            <SlotsProvider value={slots}>
              <AgentsProvider
                agents={state.agents}
                harnesses={state.connection.harnesses}
                draftModel={draftModel}
                favourites={state.favourites}
              >
                <FlagsProvider value={state.flags}>
                  <IconThemeProvider>
                    {children}
                    <Toasts />
                  </IconThemeProvider>
                </FlagsProvider>
              </AgentsProvider>
            </SlotsProvider>
          </PlaceProvider>
        </AbilitiesProvider>
      </HostProvider>
    </MotionConfig>
  )
}
