/**
 * The start on this phone (TERM-182), the ui's (`servers/phone-start.tsx`) given what the app has: the
 * shell's servers, the agents offered before there is a server to ask, and, once the server runs,
 * the store of the very window its chat will open in, so the agent is brought in and signed in over
 * the connection the chat goes on with.
 */
import type { HarnessId, PhoneServer } from '@localix-code/contracts'
import { offeredAgents } from '@localix-code/contracts'
import type { PageStore } from '@localix-code/ui'
import { PhoneStart } from '@localix-code/ui'
import type { ReactNode } from 'react'

import { inPlaceHere, machineLocation, openMachine } from '../src/host/machine-location.ts'
import type { Hub } from '../src/host/machines.ts'
import { phoneList } from '../src/host/phone/machines.ts'
import type { Start } from '../src/host/phone/start.ts'
import type { Windows } from './phone-machine.tsx'
import { windowOn } from './phone-machine.tsx'
import type { Reaches } from './phone-reach.ts'

const OFFERED = offeredAgents()

interface LiveStart {
  readonly reaches: Reaches
  readonly hub: Hub
  readonly windows: Windows
  readonly server: PhoneServer | null
  readonly agent: HarnessId | null
  readonly keep: (start: Start) => void
  readonly computer: ReactNode
  readonly back: (() => void) | undefined
  /** The start is over: the window opens on the server. */
  readonly done: (server: string) => void
}

/** The store of the window on `server`, once it runs; the page's address names it from then on. */
function storeOn(props: LiveStart): PageStore | null {
  const { server, reaches, hub, windows } = props
  if (server === null || server.phase !== 'running' || !server.installed) return null
  const here = inPlaceHere(windows.reroute)
  let location = machineLocation(phoneList([server], []), here)
  if (location.machine.id !== server.id) {
    openMachine(server.id)
    location = machineLocation(phoneList([server], []), inPlaceHere(windows.reroute))
  }
  return windowOn({ location, reaches, hub, windows }).store
}

export function LivePhoneStart(props: LiveStart) {
  const { reaches, server, keep } = props
  return (
    <PhoneStart
      servers={reaches.servers}
      server={server}
      store={storeOn(props)}
      offered={OFFERED}
      wanted={props.agent}
      choice={({ agent, server: made }) => keep({ agent, server: made ?? server?.id ?? null })}
      computer={props.computer}
      back={props.back}
      done={() => (server === null ? undefined : props.done(server.id))}
    />
  )
}
