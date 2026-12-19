/**
 * The one owner of the window's remote access switch (TERM-150): whether the computer the window
 * runs on is reachable from the account's other devices, and the one intent that turns it on and
 * off (`remote.set`). It exists only where the host runs that computer itself (the Mac app, the
 * editor's panel, a phone's own server: `RUNS_HERE`) and localixd says it (`account.remote`); a
 * device that reached the computer from afar has none, since it could not turn it on. Signed out
 * of the Localix Account it is still there, as a thing that needs the account (`account`): every
 * place says so and offers the account's own sign-in (`sign-in-page.ts`), never a switch that
 * cannot be turned. Settings ›
 * This Computer (`this-computer-section.tsx`), the composer's agent options (`composer/
 * remote-page.tsx`), the turn's hint (`session/remote-hint.tsx`) and the desktop's first run
 * (`first-run/remote-step.tsx`) all read it here, worked out once in the ui's scope, and every
 * word they say of it is `REMOTE_WORDS`.
 */
import type { AccountState, RemoteLink, ViewState } from '@localix-code/contracts'
import type { ReactNode } from 'react'
import { createContext, useContext } from 'react'

import { beginSignIn } from '../home/sign-in-page.ts'
import { useHost } from '../host.tsx'
import type { Slots } from '../slots.tsx'
import type { MachineWay } from './machine-list.ts'
import { RUNS_HERE } from './machine-list.ts'

/** Remote access of the computer the host runs, as every place that shows it reads it. */
export interface RemoteModel {
  readonly on: boolean
  readonly link: RemoteLink
  /** The computer is a phone's own server: nothing on it asks to be followed "from your phone". */
  readonly phone: boolean
  /** Where another device opens the account's computers, as the host's account names it
   *  (`MachinesSlot.opensAt`); null where the host names none. */
  readonly address: string | null
  /** Where the account stands: signed in (`in`, the switch can be turned), signing in, or out. */
  readonly account: RemoteAccount
  /** The page of a sign-in under way, opened by the place it was asked from; null for none. */
  readonly signInPage: string | null
}

/** Where the Localix Account stands, as remote access needs it. */
type RemoteAccount = 'in' | 'signing' | 'out'

/** Remote access with the way to change it, and the account's sign-in it needs. */
export interface RemoteAccess extends RemoteModel {
  readonly set: (on: boolean) => void
  readonly signIn: () => void
}

/** The computer the window is on, as its host lists it, or as the host with no list is. */
function wayOf(slots: Slots): MachineWay {
  const machines = slots.machines
  if (machines === undefined) return 'this'
  return machines.list.find((entry) => entry.id === machines.current)?.way ?? 'this'
}

/** Each sign-in state as remote access needs it: only a signed-in account links. */
const ACCOUNT: { readonly [S in AccountState]: RemoteAccount } = {
  signedOut: 'out',
  signingIn: 'signing',
  signedIn: 'in',
  needsLogin: 'out',
}

/** Remote access where the host runs the computer and localixd says it, with where the account
 *  stands; null elsewhere. */
export function remoteIn(
  state: Pick<ViewState, 'account'> & {
    readonly connection: Pick<ViewState['connection'], 'phase'>
  },
  slots: Slots,
): RemoteModel | null {
  const { remote } = state.account
  const way = wayOf(slots)
  if (remote === null || !RUNS_HERE[way] || state.connection.phase !== 'ready') return null
  const address = slots.machines?.opensAt ?? null
  return {
    on: remote.on,
    link: remote.link,
    phone: way === 'phone',
    address,
    account: ACCOUNT[state.account.state],
    signInPage: state.account.attempt?.url ?? null,
  }
}

const RemoteContext = createContext<RemoteModel | null>(null)

export function RemoteAccessProvider(props: {
  readonly value: RemoteModel | null
  readonly children: ReactNode
}) {
  return <RemoteContext.Provider value={props.value}>{props.children}</RemoteContext.Provider>
}

/** The window's remote access and its switch; null where this window cannot turn it on. */
export function useRemoteAccess(): RemoteAccess | null {
  const model = useContext(RemoteContext)
  const host = useHost()
  if (model === null) return null
  return {
    ...model,
    set: (on) => host.post({ type: 'remote.set', on }),
    signIn: () => beginSignIn(host, 'browser'),
  }
}

/** What the link is doing while remote access is on, in a person's words. */
const LINK_SAID: { readonly [L in RemoteLink]: string } = {
  connected: 'Your other devices can reach this computer.',
  unsupported:
    'Connected, but only devices allowed before reach this computer until its server is updated.',
  connecting: 'Connecting…',
  offline: 'Not connected. It connects again by itself.',
}

/** Every word said of remote access, in one place. */
export const REMOTE_WORDS = {
  name: 'Remote Access',
  what: 'Use this computer’s agents from your phone or another browser, signed in to the same account.',
  off: 'Remote Access Is Off',
  on: 'Remote Access Is On',
  turnOn: 'Turn On',
  turnOff: 'Turn Off',
  phone: 'Open on Your Phone…',
  settings: 'Settings…',
  hint: 'Turn on Remote Access to follow this from your phone.',
  needsAccount:
    'Sign in to your Localix Account to use this computer’s agents from your phone or another browser.',
  signingIn: 'Signing in…',
  signIn: 'Sign In…',
  signInToTurnOn: 'Sign In to Turn On…',
  link: (link: RemoteLink): string => LINK_SAID[link],
} as const

/** The page flags that remember a question answered once (`flags.tsx`): the turn's hint closed
 *  or acted on, and the desktop's first-run step seen. */
export const REMOTE_FLAGS = {
  hint: 'remote-access.hint-done',
  step: 'remote-access.asked',
} as const
