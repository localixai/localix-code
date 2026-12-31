/**
 * What every part of the ui reads from around it: the host, what it can do, the place, its
 * slots, the agents, the page's flags, the file icon theme and the person's reduced motion. The
 * chat (`App`) stands in it, and so does any part of the ui a host draws outside the chat (a
 * workspace's side with the session and terminal lists), so the two read one host and one state.
 * The page's one toaster stands in the first scope drawn (`toast/toaster.tsx`). Why the places
 * that read the computer have nothing yet is worked out here once (`home/machine-wait.tsx`), and
 * so is the remote access of the computer the host runs (`machines/remote-access.tsx`).
 */
import type { ConnectionView, ViewState } from '@localix-code/contracts'
import { MotionConfig } from 'motion/react'
import type { ReactNode } from 'react'
import { useMemo, useRef } from 'react'

import { AbilitiesProvider } from './abilities.tsx'
import { AgentsProvider } from './agents-context.tsx'
import { IconThemeProvider } from './controls/file-icon.tsx'
import { FlagsProvider } from './flags.tsx'
import { MachineWaitProvider, waitingOf } from './home/machine-wait.tsx'
import type { Place, UiHost } from './host.tsx'
import { HostProvider, PlaceProvider } from './host.tsx'
import { placeOptions } from './lib/session-facts.ts'
import type { MachinesSlot } from './machines/machine-list.ts'
import { RemoteAccessProvider, remoteIn } from './machines/remote-access.tsx'
import type { Slots } from './slots.tsx'
import { SlotsProvider, useSlots } from './slots.tsx'
import { VoiceCame } from './voice/voice-came.tsx'
import { VoiceProvider } from './voice/voice-context.tsx'
import { Toasts } from './toast/toaster.tsx'
import { shallowEqual } from './workspace/snapshot.ts'

export interface UiScopeProps {
  readonly state: ViewState
  readonly host: UiHost
  readonly place: Place
  readonly slots?: Slots
  readonly children: ReactNode
}

/** Stable fallback when a scope passes no slots of its own. */
const EMPTY_SLOTS: Slots = {}

/** Why the window's places have nothing yet, from the connection and the host's word for the
 *  computer it is on (`home/machine-wait.tsx`). */
function waitingIn(connection: ConnectionView, machines: MachinesSlot | undefined, kept: boolean) {
  return waitingOf({
    connection,
    entry: machines?.list.find((entry) => entry.id === machines.current),
    self: machines?.self ?? 'This device',
    now: Date.now(),
    ...(kept ? { kept } : {}),
    ...(machines?.join ? { join: machines.join } : {}),
    ...(machines ? { others: { list: machines.list, pick: machines.pick } } : {}),
  })
}

/** What a scope drawn inside another keeps of the scope around it when it names none of its
 *  own: the window's computers, the app's keeper of this one's engine (so a pane says why it does
 *  not run as the window does), and its stack of layers (a phone's Back). */
const WINDOW_WIDE = ['machines', 'keeper', 'keepsThis', 'useLayer', 'microphone'] as const

/**
 * A scope's slots with the window's own: a scope drawn inside another (the chat's pane in the
 * workspace's, whose own slots name its places) keeps the computers, the keeper and the layers of the scope
 * around it, so every place of one window reads one word for its computer, never none, and every
 * sheet of it is a step of the one Back.
 */
function withWindow(slots: Slots, around: Slots): Slots {
  const kept = WINDOW_WIDE.filter((key) => slots[key] === undefined && around[key] !== undefined)
  if (kept.length === 0) return slots
  return { ...slots, ...Object.fromEntries(kept.map((key) => [key, around[key]])) }
}

/** Keeps the previous slots object when every slot entry is unchanged across renders. */
function useStableSlots(next: Slots): Slots {
  const prev = useRef(next)
  if (!shallowEqual(prev.current, next)) prev.current = next
  return prev.current
}

export function UiScope({ state, host, place, slots: own = EMPTY_SLOTS, children }: UiScopeProps) {
  const slots = useStableSlots(withWindow(own, useSlots()))
  const draftModel = placeOptions(state.draft.options).model
  const { account, connection } = state
  const { machines, keeper, keepsThis } = slots
  const kept = keeper !== undefined && keepsThis === true
  const waiting = useMemo(() => waitingIn(connection, machines, kept), [connection, machines, kept])
  const remote = useMemo(
    () => remoteIn(account, connection.phase, machines),
    [account, connection.phase, machines],
  )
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
                denied={state.connection.denied}
              >
                <VoiceProvider view={state.voice}>
                  <FlagsProvider value={state.flags}>
                    <MachineWaitProvider value={waiting}>
                      <RemoteAccessProvider value={remote}>
                        <IconThemeProvider>
                          {children}
                          <Toasts />
                          <VoiceCame />
                        </IconThemeProvider>
                      </RemoteAccessProvider>
                    </MachineWaitProvider>
                  </FlagsProvider>
                </VoiceProvider>
              </AgentsProvider>
            </SlotsProvider>
          </PlaceProvider>
        </AbilitiesProvider>
      </HostProvider>
    </MotionConfig>
  )
}
