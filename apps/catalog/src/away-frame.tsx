/**
 * A project's new chat and an open chat while their computer cannot answer (TERM-150,
 * `?window=project-<state>` and `?window=chat-<state>`): the ui's own `Workspace` with a project
 * open, its computer's state as the account's list says it (remote access off, offline, an older
 * version), the connection being reached again. Each place, the chat's own scope included, says
 * why from the one owner (`home/machine-wait.tsx`), never a composer's skeleton.
 */
import { CWD, listState } from '@localix-code/fixtures'
import { Crumbs, Workspace } from '@localix-code/ui'
import { useState } from 'react'

import type { ComputerState } from './window-parts.tsx'
import { computersSlot, HOUR, none, partsOf, READERS } from './window-parts.tsx'

type ViewState = ReturnType<typeof listState>

const STATES = {
  'remote-off': { kind: 'remote_off' },
  offline: { kind: 'offline', seen: Date.now() - 2 * HOUR },
  'needs-update': { kind: 'needs_update' },
} as const satisfies Readonly<Record<string, ComputerState>>

/** A frame's name: where the window stands, then the computer's state. */
export type AwayName = `${'project' | 'chat'}-${keyof typeof STATES}`

/** Each frame by its name: where the window stands, and the computer's state. */
const AWAY_WINDOWS = Object.fromEntries(
  Object.entries(STATES).flatMap(([name, state]) => [
    [`project-${name}`, { chat: false, state }],
    [`chat-${name}`, { chat: true, state }],
  ]),
) as Readonly<Record<AwayName, { readonly chat: boolean; readonly state: ComputerState }>>

export function isAway(name: string): name is AwayName {
  return name in AWAY_WINDOWS
}

const NAME = CWD.split('/').at(-1) ?? 'project'

/** The window's state: a project open, its chats listed, the computer being reached again. */
function stateOf(now: number): ViewState {
  const kept = listState(now)
  return {
    ...kept,
    connection: { ...kept.connection, phase: 'starting' },
    workspace: { ...kept.workspace, folders: [{ path: CWD, name: NAME }] },
    open: {},
  }
}

export function AwayWindow(props: { readonly name: AwayName }) {
  const at = AWAY_WINDOWS[props.name]
  const [{ store, docs, layout }] = useState(() => {
    const state = stateOf(Date.now())
    const parts = partsOf(state)
    const first = state.sessions[0]
    // An open chat restored from the address: its route names it, its history not read yet.
    if (at.chat && first)
      parts.store.receive({ type: 'route', route: { kind: 'session', session: first.id } })
    return parts
  })
  const machines = computersSlot(at.state)
  const work = { store, folder: CWD, openProject: none, closeProject: none }
  return (
    <Workspace
      store={store}
      readers={READERS}
      folder={CWD}
      docs={docs}
      layout={layout}
      openProject={none}
      machine="Studio"
      machines={machines}
      lead={
        <Crumbs
          servers={[{ id: 'm1', name: 'Studio', detail: '' }]}
          server="m1"
          pickServer={none}
          addServer={none}
          work={work}
        />
      }
    />
  )
}
