/**
 * The page's own Localix Account as the window shows it (`LocalixAccountView`, the shape the
 * side, the machines list and their acts already read): where a host signs in itself (a browser,
 * the phone app), its account is the window's, not the machine's. `accountViewOf` says the gate's
 * place in that shape; `accountLens` puts it in the window's view in place of the account the
 * machine reports, keeping what is the machine's own (its devices, a device asking to join through
 * it), and tells the window again at each change of the page's.
 */
import type { HostMessage, LocalixAccountView, ViewOp } from '@localix-code/contracts'
import { NO_ACCOUNT } from '@localix-code/contracts'

import type { GateView } from './account-gate.ts'
import type { Profile } from './profile.ts'

/** What the page knows of its account now. */
export interface AccountNow {
  readonly view: GateView
  /** Who is signed in, as kept at the sign-in; null when nothing is kept. */
  readonly profile: Profile | null
  /** The person asked to sign in in this run. */
  readonly asked: boolean
  /** The account service, for Manage Account…. */
  readonly issuer: string
}

/** Six digits as a person reads them: two groups of three, leading zeros kept. */
const spaced = (code: number): string => {
  const digits = String(code).padStart(6, '0')
  return `${digits.slice(0, 3)} ${digits.slice(3)}`
}

/** Signed in as `profile` (named the account itself where the issuer gave no name). */
const signedIn = (now: AccountNow, profile: Profile | null): LocalixAccountView => ({
  ...NO_ACCOUNT,
  state: 'signedIn',
  ...(profile ?? { name: 'Localix Account' }),
  issuer: now.issuer,
})

const signedOut = (problem: string | null): LocalixAccountView => ({
  ...NO_ACCOUNT,
  state: 'signedOut',
  problem,
})

type Of<A extends GateView['at']> = Extract<GateView, { at: A }>

/** Each place of the gate, as the window shows the account. */
const VIEWS: {
  readonly [A in GateView['at']]: (view: Of<A>, now: AccountNow) => LocalixAccountView
} = {
  sign_in: (view) => signedOut(view.refused),
  // A kept session being read: the person kept, or quiet until it is known (`NO_ACCOUNT` itself).
  working: (_view, now) => {
    if (now.profile !== null) return signedIn(now, now.profile)
    return now.asked ? { ...NO_ACCOUNT, state: 'signingIn' } : NO_ACCOUNT
  },
  checking: (_view, now) => signedIn(now, now.profile),
  enrol: (view, now) => ({
    ...signedIn(now, now.profile),
    joining: { code: view.code === null ? null : spaced(view.code) },
  }),
  // Not let in: the person is signed in, and why this device is not in is the account's
  // problem to show.
  refused: (view, now) => ({
    ...signedIn(now, now.profile),
    standing: 'outside',
    problem: view.why,
  }),
  // The account not answering, or a step that did not go: said quietly, the person kept.
  stopped: (view, now) =>
    now.profile === null
      ? signedOut(view.why)
      : { ...signedIn(now, now.profile), problem: view.why },
  open: (_view, now) => signedIn(now, now.profile),
}

export function accountViewOf(now: AccountNow): LocalixAccountView {
  const of = VIEWS[now.view.at] as (view: GateView, now: AccountNow) => LocalixAccountView
  return of(now.view, now)
}

/** The page's account in place of the machine's, the machine's own parts kept. */
function merged(machine: LocalixAccountView, page: LocalixAccountView): LocalixAccountView {
  if (page === NO_ACCOUNT) return page
  const { devices, requests, standing, fingerprint } = machine
  return { ...page, devices, requests, standing, fingerprint }
}

/** What the lens follows: the page's account as the window shows it, and its changes. */
export interface AccountSource {
  readonly view: () => LocalixAccountView
  readonly subscribe: (listener: () => void) => () => void
}

export interface AccountLens {
  /** A message for the window, its machine's account replaced by the page's. */
  readonly post: (message: HostMessage) => void
  /** Tells the window the page's account as it is now. */
  readonly tell: () => void
  /** Stops listening for further changes of the page's account. */
  readonly stop: () => void
}

export function accountLens(
  source: AccountSource,
  post: (message: HostMessage) => void,
): AccountLens {
  let machine: LocalixAccountView = NO_ACCOUNT
  const opOf = (): ViewOp => ({ op: 'account', account: merged(machine, source.view()) })
  const tell = () => post({ type: 'ops', ops: [opOf()] })
  const stop = source.subscribe(tell)
  return {
    tell,
    stop,
    post: (message) => {
      // Only the view's ops carry an account.
      if (!('ops' in message)) return post(message)
      const ops = message.ops.map((op) => {
        if (op.op !== 'account') return op
        machine = op.account
        return opOf()
      })
      post({ ...message, ops })
    },
  }
}
