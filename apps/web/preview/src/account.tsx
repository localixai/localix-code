/**
 * The preview signed in to a Localix account (`bun run preview:account`, then
 * http://127.0.0.1:5312): the Web's account session (`src/host/session.ts`) at the platform run
 * on this computer (`LOCAL_STACK`, localix-platform `scripts/local up`). The person signs in as
 * `localix-web` (one click per way, the host's `AccountGate`); the page lists the account's
 * machines through the relay and opens its window, enrols itself in the account's trust log once
 * over it (the join's dialog, its code approved on a machine), and reaches the machine chosen,
 * once it joined, with
 * `relayConnect`: this computer's own port first (`LOCAL_ADDRESS`, or `?via=<ws address>`), the
 * relay after it; `?via=relay` goes through the relay alone.
 */
// A stylesheet is imported for its effect: Vite bundles it.
// oxlint-disable-next-line import/no-unassigned-import
import '@localix-code/ui/styles.css'
// oxlint-disable-next-line import/no-unassigned-import
import '@localix-code/ui/page.css'
// oxlint-disable-next-line import/no-unassigned-import
import '../../src/styles/tailwind.css'
// oxlint-disable-next-line import/no-unassigned-import
import './preview.css'
// oxlint-disable-next-line import/no-unassigned-import
import '../../src/styles/face.css'

import { enroll, LOCAL_ADDRESS, webCrypto } from '@localix-code/transport-relay'
import { applyPreferences, followOtherWindows } from '@localix-code/ui'
import type { ReactNode } from 'react'
import { StrictMode, useSyncExternalStore } from 'react'
import type { Root } from 'react-dom/client'
import { createRoot } from 'react-dom/client'

import { LOCAL_STACK } from '../../src/host/account-config.ts'
import type { GateView, Opened } from '../../src/host/account-gate.ts'
import { AccountGate } from '../../src/host/account-gate.ts'
import {
  accountComputers,
  forgetComputer,
  seenComputers,
} from '../../src/host/account-computers.ts'
import { computerReach } from '../../src/host/computer-reach.ts'
import { ownDevice, renewSockets } from '../../src/host/relay-renew.ts'
import { followNetwork } from '../../src/host/lifecycle.ts'
import { machineLocation } from '../../src/host/machine-location.ts'
import { machineWindow } from '../../src/host/machine-window.ts'
import { Machines } from '../../src/host/machines.ts'
import { pageSessionDeps } from '../../src/host/page-session.ts'
import { withoutReturn } from '../../src/host/sign-in.ts'
import { tokenWay } from '../../src/host/token-account.ts'
import { GateStep } from '../../src/window/gate-step.tsx'
import { JoinStep } from '../../src/window/join-step.tsx'
import { MachineApp } from '../../src/window/machine-app.tsx'

const element = (): HTMLElement => {
  const found = document.getElementById('root')
  if (found === null) throw new Error('the page has no root')
  return found
}

/** This computer's port to try first: `?via=relay` none, `?via=<address>` that one. */
function localAddress(): string | null {
  const via = new URL(location.href).searchParams.get('via')
  return via === 'relay' ? null : (via ?? LOCAL_ADDRESS)
}

const machines = new Machines()
const tell = { refreshed: () => undefined as void }
const session = pageSessionDeps(LOCAL_STACK, {
  refreshed: () => tell.refreshed(),
  signedOut: () => gate.signedOut(),
})

/** Where the page was when it went to sign in: its address comes back to it after. */
const BACK = 'localix.preview.back'

const gate = new AccountGate({
  // The preview signs in itself, as the app does, holding its tokens in the tab.
  account: tokenWay(session, location.origin, {
    list: (relay, token) => accountComputers(relay, token),
    watch: (relay, token, wait, signal) => seenComputers(relay, token, { wait, signal }),
    forget: (relay, token, device) => forgetComputer(relay, token, device),
    renew: async (relay, token, scope) => renewSockets(relay, token, await ownDevice(scope)),
  }),
  href: () => location.href,
  go: (address) => {
    sessionStorage.setItem(BACK, location.href)
    location.assign(address)
  },
  enroll: (ask) => enroll(webCrypto, { ...ask, name: 'Web preview' }),
})

/** The issuer's answer taken out of the address once the gate has read it, back where it was. */
function cleanAddress(): void {
  history.replaceState(null, '', sessionStorage.getItem(BACK) ?? withoutReturn(location.href))
  sessionStorage.removeItem(BACK)
}

/** The gate drawn until it opens. */
async function through(root: Root): Promise<Opened> {
  const draw = (view: GateView) => {
    if (view.at !== 'working') cleanAddress()
    root.render(<GateStep view={view} gate={gate} />)
  }
  const stop = gate.subscribe(draw)
  draw(gate.view())
  void gate.open()
  const opened = await gate.ready
  stop()
  return opened
}

/** The window, with this page's joining the account over it as it goes. */
function Joining(props: { readonly on: readonly string[]; readonly children: ReactNode }) {
  const view = useSyncExternalStore(
    (heard) => gate.subscribe(heard),
    () => gate.view(),
  )
  return (
    <>
      {props.children}
      <JoinStep view={view} gate={gate} on={props.on} self="this browser" />
    </>
  )
}

async function start(): Promise<void> {
  applyPreferences()
  followOtherWindows()
  const root = createRoot(element())
  const opened = await through(root)
  const { scope } = opened.session
  tell.refreshed = () => machines.tokenRefreshed(scope)
  window.addEventListener('online', () => void opened.session.refresh())
  // The account's computers on their link: the rig's daemon is one.
  const found = opened.computers.filter((computer) => computer.online)
  const list = found.map((m) => ({ id: m.device, name: m.name, root: '', detail: m.hostname }))
  const { machine, folder, kept, closed, route, openProject, select } = machineLocation(list)
  followNetwork(window, machines)
  const signOut = () =>
    machines
      .signedOut(scope)
      .then(() => gate.signOut())
      .then(() => location.reload())
  const built = machineWindow({
    at: { id: machine.id, name: machine.name, folder, kept, closed },
    route,
    // By the account as it is, or by the log once this page joined it (`computerReach`).
    connect: computerReach({
      opened,
      row: (device) => {
        const row = found.find((each) => each.device === device)
        return row ? Promise.resolve(row) : Promise.reject(new Error('no such computer'))
      },
      joined: gate.joined,
      local: localAddress(),
    })(machine.id),
    signOut: () => void signOut(),
    // The page's Sign Out is the page's alone: it never signs the machine out.
    acts: { ask: () => undefined, signOut },
    hub: { machines, scope },
  })
  const parts = {
    store: built.store,
    readers: built.readers,
    docs: built.docs,
    agentWindow: true as const,
    layout: built.layout,
    asks: built.asks,
    folder,
    machine,
    list,
    select,
    closed,
    closeProject: () => openProject(''),
    request: built.host.request,
    openProject,
  }
  root.render(
    <StrictMode>
      <Joining on={found.map((m) => m.name)}>
        <MachineApp parts={parts} />
      </Joining>
    </StrictMode>,
  )
}

start().catch((error: unknown) => {
  element().textContent = `The account preview did not start: ${String(error)}`
})
