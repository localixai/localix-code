/**
 * The Localix Account localixd is signed in to, and the account's devices, for the localixd
 * screen and the dialog that asks the person to let a new device in. Asked once the daemon is
 * ready (`_ai.localix/auth/status`, `trust/state`, `trust/requests`), then followed by what it
 * tells (`auth/changed`, `trust/changed`, `trust/request`); the person's acts go to it
 * (`auth/begin`, `auth/cancel`, `auth/signOut`, `trust/approve`, `trust/deny`, `trust/remove`,
 * `trust/rename`) and what it answers is shown. Every word shown is localixd's.
 */
import type {
  AccountDeviceView,
  AccountIntent,
  AccountState,
  JoinRequestView,
  LocalixAccountView,
  ShellRule,
} from '@localix-code/contracts'
import { ACCOUNT_STATES, TRUST_STANDINGS } from '@localix-code/contracts'

import { onShellIntent } from './devices.ts'
import { onRemoteSet, remoteOf } from './remote-access.ts'
import { refused } from './errors.ts'
import type { Answers } from './answers.ts'
import type { CallError } from './link.ts'
import type { Tx } from './tx.ts'
import { call, effect, emit, log } from './tx.ts'
import type { Obj } from './wire.ts'
import { bool, child, list, obj, str } from './wire.ts'

/** The capability localixd asks for every device's act but reading the log's state. */
const MANAGE = 'devices.manage'

function show(tx: Tx, change: Partial<LocalixAccountView>): void {
  emit(tx, { op: 'account', account: { ...tx.state.view.account, ...change } })
}

function known<T extends string>(values: readonly T[], value: string | null, other: T): T {
  return values.includes(value as T) ? (value as T) : other
}

const manages = (tx: Tx): boolean => !tx.state.view.connection.denied.includes(MANAGE)

/** How a sign-in that ended reads, when localixd gave no words of its own. */
const ENDED: Readonly<Record<string, string>> = {
  denied: 'The sign-in was turned down.',
  failed: 'The sign-in did not go through.',
}

function endedSaid(ended: Obj | null): string | null {
  if (!ended) return null
  const why = str(ended, 'why') ?? ''
  // A sign-in that ends by itself (its time ran out, another took its place) is no problem to say:
  // the row is Sign In again, quietly.
  if (why === 'cancelled' || why === 'replaced' || why === 'expired') return null
  return str(ended, 'message') ?? ENDED[why] ?? 'The sign-in ended.'
}

/** What `auth/status` and `auth/changed` say, as the screen shows it. */
function authOf(payload: unknown): Partial<LocalixAccountView> {
  const body = obj(payload)
  const state = known(ACCOUNT_STATES, str(body, 'state'), 'signedOut')
  const account = child(body, 'account')
  const attempt = child(body, 'attempt')
  const url = str(attempt, 'url')
  const begun =
    state === 'signingIn' && attempt && url
      ? { id: str(attempt, 'attemptId') ?? '', url, userCode: str(attempt, 'userCode') }
      : null
  const problem = str(body, 'problem') ?? endedSaid(child(body, 'ended'))
  const out = state === 'signedOut' ? OUT : {}
  return {
    ...out,
    state,
    email: str(account, 'email'),
    name: str(account, 'name'),
    login: str(account, 'login'),
    picture: kept(str(account, 'picture')),
    issuer: str(account, 'issuer'),
    attempt: begun,
    problem,
    remote: remoteOf(body),
  }
}

/** A picture as localixd keeps it, a `data:` URL of an image; anything else is not drawn. */
const kept = (picture: string | null): string | null =>
  picture?.startsWith('data:image/') ? picture : null

/** What a signed-out daemon holds of the account's devices: nothing. */
const OUT: Partial<LocalixAccountView> = {
  standing: 'unknown',
  fingerprint: null,
  devices: [],
  requests: [],
  joining: null,
}

function deviceOf(at: Obj): AccountDeviceView | null {
  const id = str(at, 'device')
  if (id === null) return null
  return {
    id,
    name: str(at, 'name') ?? id,
    platform: str(at, 'platform') ?? '',
    here: bool(at, 'this') === true,
  }
}

/** What `trust/state` and `trust/changed` say (and the acts that answer with it). */
function trustOf(payload: unknown): Partial<LocalixAccountView> {
  const body = obj(payload)
  const joining = child(body, 'joining')
  return {
    standing: known(TRUST_STANDINGS, str(body, 'standing'), 'unknown'),
    fingerprint: str(body, 'fingerprint'),
    devices: list(body, 'devices').flatMap((at) => deviceOf(at) ?? []),
    joining: joining ? { code: str(joining, 'code') } : null,
    problem: str(body, 'problem'),
  }
}

function requestOf(at: Obj): JoinRequestView | null {
  const rid = str(at, 'rid')
  if (rid === null) return null
  return {
    rid,
    name: str(at, 'name') ?? 'A new device',
    platform: str(at, 'platform') ?? '',
    ready: bool(at, 'ready') === true,
  }
}

function without(tx: Tx, rid: string): readonly JoinRequestView[] {
  return tx.state.view.account.requests.filter((request) => request.rid !== rid)
}

function askTrust(tx: Tx): void {
  call(tx, '_ai.localix/trust/state', {}, { kind: 'trust', what: null, rid: null })
  if (manages(tx)) call(tx, '_ai.localix/trust/requests', {}, { kind: 'trustRequests' })
}

/** Asked once the daemon is ready, and again after every link. */
export function askAccount(tx: Tx): void {
  call(tx, '_ai.localix/auth/status', {}, { kind: 'account' })
  askTrust(tx)
}

/** The sign-in as `auth/status` answered it, asked with the devices. */
function onAuth(tx: Tx, payload: unknown): void {
  show(tx, authOf(payload))
}

/** Which sign-in states hold an account's devices to read. */
const SIGNED_IN: Readonly<Record<AccountState, boolean>> = {
  signedOut: false,
  signingIn: false,
  needsLogin: false,
  signedIn: true,
}

/** The sign-in changed: once signed in anew, the devices are another account's, or unread. */
export function onAuthChanged(tx: Tx, payload: unknown): void {
  const was = tx.state.view.account.state
  const change = authOf(payload)
  show(tx, change)
  if (change.state && SIGNED_IN[change.state] && !SIGNED_IN[was]) askTrust(tx)
}

export function onTrust(tx: Tx, payload: unknown): void {
  show(tx, trustOf(payload))
}

function onRequests(tx: Tx, payload: unknown): void {
  show(tx, { requests: list(obj(payload), 'requests').flatMap((at) => requestOf(at) ?? []) })
}

/** A request moved: on a device of the log it is read again (whether its code shows); on the
 *  machine that asks, its code shows or the request ends. */
export function onRequest(tx: Tx, payload: unknown): void {
  const body = obj(payload)
  const rid = str(body, 'rid')
  if (rid === null) return
  const ended = str(body, 'ended')
  const side = str(body, 'side')
  if (side === 'approve') {
    if (ended !== null) return show(tx, { requests: without(tx, rid) })
    if (manages(tx)) call(tx, '_ai.localix/trust/requests', {}, { kind: 'trustRequests' })
    return
  }
  if (side !== 'join') return
  if (ended === null) return show(tx, { joining: { code: str(body, 'code') } })
  show(tx, { joining: null })
}

/** An answer that said the account's devices as they are now, after an act. */
function onTrustAct(tx: Tx, rid: string | null, payload: unknown, shell?: ShellRule): void {
  // An act's answer is the log's state only where it says the standing: an approval answers
  // with the device let in, and the state follows by `trust/changed`; read as a state, it would
  // empty the account's devices until then.
  const state = str(obj(payload), 'standing') === null ? {} : trustOf(payload)
  show(tx, { ...state, ...(rid ? { requests: without(tx, rid) } : {}) })
  // A device let in whose role on this machine could not be written: it is in the account and
  // may do nothing here yet, which the person must be told rather than find out.
  const unkept = str(obj(payload), 'grantError')
  if (unkept !== null) {
    const text = `The device was let in, but its role was not kept: ${unkept}`
    log(tx, 'warn', text)
    effect(tx, { kind: 'notify', level: 'error', text, session: null })
    return
  }
  // The terminal rule chosen with the approval, set on the device its answer names.
  const device = str(obj(payload), 'device')
  if (shell !== undefined && device !== null)
    onShellIntent(tx, { type: 'devices.shell', device, rule: shell })
}

function onBegun(tx: Tx, payload: unknown): void {
  const body = obj(payload)
  const url = str(body, 'url')
  if (url === null) return
  show(tx, {
    state: 'signingIn',
    attempt: { id: str(body, 'attemptId') ?? '', url, userCode: str(body, 'userCode') },
    problem: null,
  })
}

/** An act localixd refused: said as a notice, in its words; a request it ended is gone. */
function onAccountFailed(tx: Tx, what: string, rid: string | null, error: CallError): void {
  if (rid) show(tx, { requests: without(tx, rid) })
  refused(tx, what, null, error)
}

type Acts = {
  readonly [T in AccountIntent['type']]: (
    tx: Tx,
    intent: Extract<AccountIntent, { type: T }>,
  ) => void
}

/** Each act of the person on the account, sent to localixd. */
const ACTS: Acts = {
  'account.signin': (tx, intent) =>
    call(tx, '_ai.localix/auth/begin', { how: intent.how }, { kind: 'accountBegin' }),
  // Shown signed out at once, as the press is made: the revocation at the account's server may
  // take a while, and the row must not look as if nothing heard it. Refused, the sign-in is read
  // again as localixd holds it (`ACCOUNT_ANSWERS.accountOut`).
  'account.signout': (tx) => {
    show(tx, { ...OUT, state: 'signedOut', attempt: null, problem: null })
    call(
      tx,
      '_ai.localix/auth/signOut',
      {},
      { kind: 'accountOut', what: 'localixd could not sign out' },
    )
  },
  'device.approve': (tx, intent) =>
    call(
      tx,
      '_ai.localix/trust/approve',
      {
        rid: intent.rid,
        code: intent.code,
        ...(intent.role === null ? {} : { grant: { profile: intent.role } }),
      },
      {
        kind: 'trust',
        what: 'The device was not let in',
        rid: intent.rid,
        ...(intent.shell === null ? {} : { shell: intent.shell }),
      },
    ),
  'device.deny': (tx, intent) => {
    show(tx, { requests: without(tx, intent.rid) })
    call(
      tx,
      '_ai.localix/trust/deny',
      { rid: intent.rid },
      { kind: 'accountAct', what: 'The request could not be turned away' },
    )
  },
  'device.remove': (tx, intent) =>
    call(
      tx,
      '_ai.localix/trust/remove',
      { device: intent.device },
      { kind: 'trust', what: 'The device could not be removed', rid: null },
    ),
  'device.rename': (tx, intent) =>
    call(
      tx,
      '_ai.localix/trust/rename',
      { device: intent.device, name: intent.name },
      { kind: 'trust', what: 'The device could not be renamed', rid: null },
    ),
  'remote.set': (tx, intent) => onRemoteSet(tx, intent.on),
}

export function onAccountIntent(tx: Tx, intent: AccountIntent): void {
  const act = ACTS[intent.type] as (tx: Tx, intent: AccountIntent) => void
  act(tx, intent)
}

const quiet = () => undefined

/** How localixd's answers to the account's calls are taken: spread into the core's answers. */
export const ACCOUNT_ANSWERS: Pick<
  Answers,
  'account' | 'accountBegin' | 'accountAct' | 'accountOut' | 'trust' | 'trustRequests'
> = {
  account: {
    ok: (tx, _tag, result) => onAuth(tx, result),
    fail: (tx, _tag, error) => {
      log(tx, 'warn', `the account could not be read: ${error.message}`)
      // Read, if as nothing: the page offers Sign In rather than waiting on an answer that failed.
      show(tx, {})
    },
  },
  accountBegin: {
    ok: (tx, _tag, result) => onBegun(tx, result),
    fail: (tx, _tag, error) => onAccountFailed(tx, 'The sign-in could not start', null, error),
  },
  accountAct: { ok: quiet, fail: (tx, tag, error) => onAccountFailed(tx, tag.what, null, error) },
  accountOut: {
    ok: quiet,
    fail: (tx, tag, error) => {
      onAccountFailed(tx, tag.what, null, error)
      call(tx, '_ai.localix/auth/status', {}, { kind: 'account' })
    },
  },
  trust: {
    ok: (tx, tag, result) => onTrustAct(tx, tag.rid, result, tag.shell),
    fail: (tx, tag, error) =>
      tag.what === null
        ? log(tx, 'warn', `the account's devices could not be read: ${error.message}`)
        : onAccountFailed(tx, tag.what, tag.rid, error),
  },
  trustRequests: {
    ok: (tx, _tag, result) => onRequests(tx, result),
    fail: (tx, _tag, error) => log(tx, 'warn', `the requests could not be read: ${error.message}`),
  },
}
