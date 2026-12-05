/**
 * The sheets about servers, opened from the drawer, Settings and a problem's Settings button: the
 * list of servers, a server's form (one on another machine), and for the servers this phone runs,
 * adding one, its own sheet, an agent's sign-in and the agents' keys. The connected server's
 * "edit" is its form, or its own sheet when this phone runs it.
 */
import type { HarnessId, Intent, SignInState } from '@localix-code/contracts'
import type { PageStore } from '@localix-code/ui'
import { useState, useSyncExternalStore } from 'react'

import type { FormShown } from './connection-sheet.tsx'
import { ConnectionSheet } from './connection-sheet.tsx'
import type { Daemons } from './connections.ts'
import { ServersSheet } from './servers-sheet.tsx'
import { AddServerSheet } from './add-server-sheet.tsx'
import { LocalSheet } from './local-sheet.tsx'
import { KeysSheet } from './local-signin.tsx'
import { AgentSignIn } from './agent-signin.tsx'
import { HARNESS_OF } from './local-status.ts'
import type { AgentKey } from './local-wire.ts'
import type { Local } from './local.ts'

/** The sheets of the servers this phone runs, opened from the servers' list and Settings. */
function LocalSheets(props: {
  readonly local: Local
  readonly daemons: Daemons
  readonly manage: string | null
  readonly setManage: (id: string | null) => void
  readonly adding: boolean
  readonly setAdding: (open: boolean) => void
  readonly another: () => void
  /** Opens the agents panel of the connected server. */
  readonly showAgents: () => void
  /** Whether each agent of the connected server is signed in, as localixd last said. */
  readonly signedIn: Readonly<Record<HarnessId, SignInState>>
}) {
  const { local, daemons, manage, setManage, adding, setAdding, another, showAgents, signedIn } =
    props
  const [keys, setKeys] = useState<string | null>(null)
  return (
    <>
      <AddServerSheet
        open={adding}
        close={() => setAdding(false)}
        local={local}
        another={another}
        create={daemons.createLocal}
      />
      <LocalSheet
        local={local}
        id={manage}
        close={() => setManage(null)}
        openAgents={
          manage !== null && manage === daemons.current.local
            ? () => {
                setManage(null)
                showAgents()
              }
            : null
        }
        signedIn={(agent: AgentKey) =>
          manage !== null && manage === daemons.current.local
            ? (signedIn[HARNESS_OF[agent] as HarnessId] ?? 'unknown')
            : 'unknown'
        }
        keys={() => setKeys(manage)}
        removed={daemons.removedLocal}
      />
      <KeysSheet local={local} id={keys} close={() => setKeys(null)} />
    </>
  )
}

/** Which server sheets are open, and how the connected server is edited. */
export interface SheetsState {
  readonly servers: boolean
  readonly setServers: (open: boolean) => void
  readonly form: FormShown
  readonly setForm: (shown: FormShown) => void
  readonly manage: string | null
  readonly setManage: (id: string | null) => void
  readonly adding: boolean
  readonly setAdding: (open: boolean) => void
  readonly edit: (shown: FormShown) => void
  /** The agent being signed in, by its harness's id: from a server's sheet, a chat, the panel. */
  readonly signIn: string | null
  readonly setSignIn: (harness: string | null) => void
}

export function useServerSheets(daemons: Daemons, showLocal: string | null): SheetsState {
  const [servers, setServers] = useState(false)
  const [form, setForm] = useState<FormShown>(null)
  const [manage, setManage] = useState<string | null>(showLocal)
  const [adding, setAdding] = useState(false)
  const [signIn, setSignIn] = useState<string | null>(null)
  const edit = (shown: FormShown) => {
    const mine = daemons.current.local
    if (shown === 'edit' && mine !== undefined) setManage(mine)
    else setForm(shown)
  }
  return {
    servers,
    setServers,
    form,
    setForm,
    manage,
    setManage,
    adding,
    setAdding,
    edit,
    signIn,
    setSignIn,
  }
}

export function ServerSheets(props: {
  readonly store: PageStore
  readonly daemons: Daemons
  readonly sheets: SheetsState
  readonly act: (intent: Intent) => void
}) {
  const { store, daemons, sheets, act } = props
  const { signedIn } = useSyncExternalStore(store.subscribe, store.snapshot).view.agents
  return (
    <>
      <ServersSheet
        store={store}
        daemons={daemons}
        open={sheets.servers}
        setOpen={sheets.setServers}
        form={sheets.edit}
        manage={(id) => {
          sheets.setServers(false)
          sheets.setManage(id)
        }}
        add={() => {
          sheets.setServers(false)
          sheets.setAdding(true)
        }}
      />
      <ConnectionSheet shown={sheets.form} close={() => sheets.setForm(null)} daemons={daemons} />
      <AgentSignIn
        store={store}
        local={daemons.local}
        current={daemons.current}
        harness={sheets.signIn}
        act={act}
        close={() => sheets.setSignIn(null)}
      />
      {daemons.local === null ? null : (
        <LocalSheets
          local={daemons.local}
          daemons={daemons}
          manage={sheets.manage}
          setManage={sheets.setManage}
          adding={sheets.adding}
          setAdding={sheets.setAdding}
          another={() => sheets.setForm('add')}
          showAgents={() => store.receive({ type: 'show', screen: 'agents' })}
          signedIn={signedIn}
        />
      )}
    </>
  )
}
