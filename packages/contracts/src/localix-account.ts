/**
 * The person's Localix Account as the localixd screen shows it: who is signed in
 * (`_ai.localix/account/*`), and the account's devices as localixd's trust log holds them
 * (`_ai.localix/trust/state`, `trust/requests`, the `trust/changed` and `trust/request`
 * notifications): the devices of the log, the new ones asking to join, and this machine's own
 * request while it waits. Plain data the core fills; every word of it is localixd's.
 */

/** Where this machine stands in the account's devices. A standing localixd names that is not
 *  here reads as `unknown`, with its `problem`. */
export const TRUST_STANDINGS = [
  'unknown',
  'member',
  'outside',
  'joining',
  'conflict',
  'split',
] as const
export type TrustStanding = (typeof TRUST_STANDINGS)[number]

import type { DeviceRole } from './machine.ts'

/** One device of the account's trust log. */
export interface AccountDeviceView {
  /** Its device id, 32 hex characters. */
  readonly id: string
  readonly name: string
  /** As it said: `macos`, `linux`, `windows`, `ios`, `android`, `browser`, or another. */
  readonly platform: string
  /** Whether it is the machine this localixd runs on. */
  readonly here: boolean
}

/** A new device asking to join, as a device of the log sees it. */
export interface JoinRequestView {
  /** The request's id, 22 base64url characters. */
  readonly rid: string
  readonly name: string
  readonly platform: string
  /** Whether the new device shows its code yet: until then there is nothing to type. */
  readonly ready: boolean
}

/** Where the sign-in stands. A state localixd names that is not here reads as `signedOut`. */
export const ACCOUNT_STATES = ['signedOut', 'signingIn', 'signedIn', 'needsLogin'] as const
export type AccountState = (typeof ACCOUNT_STATES)[number]

/** A sign-in begun: the page to open, and the code to type there for a sign-in by code. */
export interface SignInAttemptView {
  readonly id: string
  readonly url: string
  readonly userCode: string | null
}

/** The Localix Account signed in to localixd, and its devices. */
export interface LocalixAccountView {
  readonly state: AccountState
  /** Who is signed in: the address, and the name when the account gives one. */
  readonly email: string | null
  readonly name: string | null
  /** The account's login at the issuer (`preferred_username`). */
  readonly login: string | null
  /** The account's picture, a `data:image/…` URL localixd fetched and keeps: never an address. */
  readonly picture: string | null
  /** The issuer the account is of, where it is managed: `https://id.localix.ai`. */
  readonly issuer: string | null
  readonly attempt: SignInAttemptView | null
  readonly standing: TrustStanding
  /** The log's fingerprint, `XXXX-XXXX-XXXX-XXXX`: every device of the account shows the same. */
  readonly fingerprint: string | null
  readonly devices: readonly AccountDeviceView[]
  readonly requests: readonly JoinRequestView[]
  /** Whether this machine gives a new device its role with the approval (`device.approve`'s
   *  `role`); a localixd that does not lets it in with what its own file says. */
  readonly roles: boolean
  /** This machine's own request while it waits, and its code once a device of the log shows it. */
  readonly joining: { readonly code: string | null } | null
  /** What went wrong, in localixd's words (a sign-in ended, a conflict, a split, a log not read). */
  readonly problem: string | null
}

/** Before localixd has said anything of the account. */
export const NO_ACCOUNT: LocalixAccountView = {
  state: 'signedOut',
  email: null,
  name: null,
  login: null,
  picture: null,
  issuer: null,
  attempt: null,
  standing: 'unknown',
  fingerprint: null,
  devices: [],
  requests: [],
  roles: false,
  joining: null,
  problem: null,
}

/** The person's acts on the account and its devices, by their type. */
export const ACCOUNT_INTENT_NAMES = [
  'account.signin',
  'account.signout',
  'device.approve',
  'device.deny',
  'device.remove',
  'device.rename',
] as const

export type AccountIntent =
  /** Sign localixd in to the Localix Account: in a browser of this machine, or by a code typed on
   *  any device (`_ai.localix/auth/begin`); sign out. A sign-in begun ends by itself (localixd's
   *  time for it runs out, or a new one takes its place); the person never cancels it. */
  | { readonly type: 'account.signin'; readonly how: 'browser' | 'code' }
  | { readonly type: 'account.signout' }
  /** Let a new device into the account with the code it shows, giving it `role` on this machine
   *  (null where the machine takes none, `LocalixAccountView.roles`), or turn it away
   *  (`_ai.localix/trust/approve`, `trust/deny`). */
  | {
      readonly type: 'device.approve'
      readonly rid: string
      readonly code: string
      readonly role: DeviceRole | null
    }
  | { readonly type: 'device.deny'; readonly rid: string }
  /** Take a device out of the account, or name it anew (`trust/remove`, `trust/rename`). */
  | { readonly type: 'device.remove'; readonly device: string }
  | { readonly type: 'device.rename'; readonly device: string; readonly name: string }
