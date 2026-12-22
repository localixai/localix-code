/**
 * A window with no machine, on every host (a phone after Skip, a browser that has not paired with
 * this computer, an app whose machines could not be read): the workspace a machine's window is,
 * its crumbs or top line, its side or drawer, Settings and Machines, with nothing to reach, never
 * a gate in its place. Its new chat shows the ways to a machine the host has (`Slots.noDaemon`,
 * the first screen's steps in its place), and Machines adds one where the host can. Nothing is
 * asked of a machine: the page stays as a page starts, and every request is refused.
 */
import { consoleLog, workspaceOf } from '@localix-code/runtime'
import {
  createDocsStore,
  createLayoutStore,
  createPageStore,
  createWorkspaceAsks,
  PAGE_ROUTE_PORT,
} from '@localix-code/ui'
import type { AppSettings, MachinesSlot } from '@localix-code/ui'
import type { ReactNode } from 'react'
import { useEffect, useSyncExternalStore } from 'react'

import { accountLens } from '../src/host/account-view.ts'
import type { MachineSource } from '../src/host/machine-list.ts'
import { NO_MACHINES } from '../src/host/machine-list.ts'
import type { PageAccount } from '../src/host/page-account.ts'
import { actOf } from '../src/host/page-acts.ts'
import { openBareRoute } from '../src/host/window-route.ts'
import { MachineApp } from '../src/window/machine-app.tsx'

/** The machine the window stands for: none, named so in the top line and the machine's menu. */
const NO_MACHINE = { id: 'none', name: 'No Computer', detail: '', root: '' }

/** What the window keeps in the page's storage, apart from any machine's. */
const KEPT = 'machine.none'

/** Refused, as there is no machine to ask. */
const refuse = () => Promise.reject(new Error('There is no machine yet.'))

/**
 * The window's parts, built once: a page that stays starting with no chats, its documents and its
 * layout; and, where the host signs in itself (`account`), the page's own Localix Account in the
 * side and in Machines, as it stands, its acts the account's.
 */
export function noneParts(account: PageAccount | null) {
  // Its account's acts are the page's; with no machine, every other act goes nowhere.
  const act = actOf(account, () => undefined)
  const store = createPageStore({
    post: act,
    saved: null,
    save: () => undefined,
  })
  // No machine, no chats or recent projects: mark the connection missing so nothing stays on skeletons.
  store.receive({
    type: 'ops',
    ops: [
      {
        op: 'connection',
        connection: { ...store.snapshot().view.connection, phase: 'missing' },
      },
      { op: 'sessions', rows: [], listing: 'complete' },
    ],
  })
  if (account) accountLens(account, (message) => store.receive(message)).tell()
  return {
    account: account !== null,
    store,
    readers: workspaceOf(refuse, ''),
    docs: createDocsStore(localStorage, `${KEPT}.docs`, (text) => consoleLog.warn(text)),
    layout: createLayoutStore(localStorage, `${KEPT}.layout`),
    asks: createWorkspaceAsks(),
  }
}

export interface NoMachineProps {
  readonly parts: ReturnType<typeof noneParts>
  /** What the new chat shows: the host's ways to a machine. */
  readonly ways: ReactNode
  /** Adds a machine (the crumbs' Add Machine…, Machines' Add Machine…); none where the host's
   *  one way is the new chat's. */
  readonly add?: () => void
  /** The host's sheets over the window (a phone's Add Machine). */
  readonly over?: ReactNode
  /** What the host's app adds to Settings of its own. */
  readonly app?: AppSettings
  /** The machines the window may open though it is on none (the account's, once signed in), and
   *  how one opens. */
  readonly others?: { readonly source: MachineSource; readonly pick: (id: string) => void }
}

export function NoMachine(props: NoMachineProps) {
  const { add, others } = props
  const source = others?.source ?? NO_MACHINES
  const list = useSyncExternalStore(source.subscribe, source.now)
  const { account, ...parts } = props.parts
  useEffect(() => openBareRoute(PAGE_ROUTE_PORT), [])
  const machines: MachinesSlot = {
    list,
    current: NO_MACHINE.id,
    pick: others?.pick ?? (() => undefined),
    ...(add ? { add } : {}),
    ...(account ? { account: true as const } : {}),
  }
  return (
    <MachineApp
      parts={{
        ...parts,
        ...(account ? {} : { noAccount: true as const }),
        folder: '',
        machine: NO_MACHINE,
        list,
        select: machines.pick,
        ...(add ? { add: () => Promise.resolve(add()), addAlways: true as const } : {}),
        closed: false,
        closeProject: () => undefined,
        request: refuse,
        openProject: () => undefined,
        machines,
        noDaemon: props.ways,
        ...(props.over ? { over: props.over } : {}),
        ...(props.app ? { app: props.app } : {}),
      }}
    />
  )
}
