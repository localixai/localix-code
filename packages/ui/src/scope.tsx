/**
 * What every part of the ui reads from around it: the host, what it can do, the place, its
 * slots, the agents, the page's flags, the file icon theme and the person's reduced motion. The
 * chat (`App`) stands in it, and so does any part of the ui a host draws outside the chat (a
 * workspace's side with the session and terminal lists), so the two read one host and one state.
 * The page's one toaster stands in the first scope drawn (`toast/toaster.tsx`). Why the places
 * that read the computer have nothing yet is worked out here once (`home/machine-wait.tsx`), and
 * so is the remote access of the computer the host runs (`machines/remote-access.tsx`).
 */
import type { ViewState } from '@localix-code/contracts'
import { MotionConfig } from 'motion/react'
import type { ReactNode } from 'react'

import { AbilitiesProvider } from './abilities.tsx'
import { AgentsProvider } from './agents-context.tsx'
import { IconThemeProvider } from './controls/file-icon.tsx'
import { FlagsProvider } from './flags.tsx'
import { MachineWaitProvider, waitingOf } from './home/machine-wait.tsx'
import type { Place, UiHost } from './host.tsx'
import { HostProvider, PlaceProvider } from './host.tsx'
import { placeOptions } from './lib/session-facts.ts'
import { RemoteAccessProvider, remoteIn } from './machines/remote-access.tsx'
import type { Slots } from './slots.tsx'
import { SlotsProvider, useSlots } from './slots.tsx'
import { Toasts } from './toast/toaster.tsx'

export interface UiScopeProps {
  readonly state: ViewState
  readonly host: UiHost
  readonly place: Place
  readonly slots?: Slots
  readonly children: ReactNode
}

/** Why the window's places have nothing yet, from the connection and the host's word for the
 *  computer it is on (`home/machine-wait.tsx`). */
function waitingIn(state: ViewState, slots: Slots) {
  const machines = slots.machines
  return waitingOf({
    connection: state.connection,
    entry: machines?.list.find((entry) => entry.id === machines.current),
    self: machines?.self ?? 'This device',
    now: Date.now(),
    ...(machines?.join ? { join: machines.join } : {}),
    ...(machines ? { others: { list: machines.list, pick: machines.pick } } : {}),
  })
}

/** What a scope drawn inside another keeps of the scope around it when it names none of its
 *  own: the window's computers, and its stack of layers (a phone's Back). */
const WINDOW_WIDE = ['machines', 'useLayer'] as const

/**
 * A scope's slots with the window's own: a scope drawn inside another (the chat's pane in the
 * workspace's, whose own slots name its places) keeps the computers and the layers of the scope
 * around it, so every place of one window reads one word for its computer, never none, and every
 * sheet of it is a step of the one Back.
 */
function withWindow(slots: Slots, around: Slots): Slots {
  const kept = WINDOW_WIDE.filter((key) => slots[key] === undefined && around[key] !== undefined)
  if (kept.length === 0) return slots
  return { ...slots, ...Object.fromEntries(kept.map((key) => [key, around[key]])) }
}

export function UiScope({ state, host, place, slots: own = {}, children }: UiScopeProps) {
  const slots = withWindow(own, useSlots())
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
                computer={state.system?.name ?? null}
              >
                <FlagsProvider value={state.flags}>
                  <MachineWaitProvider value={waitingIn(state, slots)}>
                    <RemoteAccessProvider value={remoteIn(state, slots)}>
                      <IconThemeProvider>
                        {children}
                        <Toasts />
                      </IconThemeProvider>
                    </RemoteAccessProvider>
                  </MachineWaitProvider>
                </FlagsProvider>
              </AgentsProvider>
            </SlotsProvider>
          </PlaceProvider>
        </AbilitiesProvider>
      </HostProvider>
    </MotionConfig>
  )
}
