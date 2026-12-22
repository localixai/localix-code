/**
 * The account session of a page that holds its own tokens (the app on the Mac and the phone,
 * `token-account.ts`; the Web in a browser holds none, `service-account.ts`): the sign-in
 * finished (the code exchanged at `/oauth/token`, then the relay's token asked by a refresh naming
 * the relay as `resource`), the token refreshed before it ends by one timer for that moment, and
 * sign-out.
 *
 * Where the tokens live, and why:
 * - The access token (the relay's, short-lived) is held in memory only: it is what every request
 *   and ticket carries, and nothing outlives the page with it.
 * - The refresh token is kept in the store the host gives (`SessionDeps.store`): the Mac app's own
 *   `localStorage`, which no site shares, and the phone app's private files (`phone/kept.ts`), so
 *   the session outlives the app's process. A page in a tab (the account preview) keeps it in
 *   `sessionStorage`: a reload stays signed in, a closed tab forgets it, and no two tabs share a
 *   token whose rotation (a spent one comes back revoked) they would race for.
 * - The sign-in under way (`state` and the PKCE verifier) is in the same store from the
 *   redirect out until its own answer comes back, then forgotten; an answer that is not for it
 *   (another `state`) is refused and leaves it waiting.
 * What ends the session is the issuer saying the grant is gone (`invalid_grant`), and nothing
 * else: an issuer out of reach, busy (429, 503) or answering an error of its own leaves the token
 * as it is, and the refresh is tried again later, each wait longer than the last, or when the
 * page calls `refresh` (the network back, the page shown again). One refresh runs at a time: the
 * issuer rotates the refresh token, and a second request with the spent one would revoke the
 * whole grant.
 */
import type { Scope } from '@localix-code/transport-relay'

import type { AccountConfig, Fetch, Way } from './account-config.ts'
import { SignInError } from './account-port.ts'
import type { Profile } from './profile.ts'
import { askProfile, keptOf } from './profile.ts'
import type { Entropy, Pending } from './sign-in.ts'
import { FORGED, readReturn, startSignIn } from './sign-in.ts'
import type { TokenAnswer } from './tokens.ts'
import { claimsOf, readTokenAnswer, refreshAt } from './tokens.ts'

/** Where a session is kept: `sessionStorage` in a tab, the Mac app's own storage; in the phone app,
 *  the app's private files kept by its shell, since the system ends its process when it likes
 *  (`phone/kept.ts`). */
export type TabStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

export interface SessionDeps extends Entropy {
  readonly config: AccountConfig
  readonly fetch: Fetch
  readonly store: TabStore
  readonly now: () => number
  /** Runs `run` once at `at` (ms on `now`'s clock); returns how to call it off. */
  readonly at: (at: number, run: () => void) => () => void
  /** The token changed: hosts waiting for one connect again. */
  readonly refreshed: () => void
  /** The session ended: `refused` when the issuer said the grant is gone, else signed out. */
  readonly signedOut: (refused: boolean) => void
}

/** The issuer's answers that mean the grant itself is gone (RFC 6749 5.2); `signed_out` is the
 *  page's own, for a refresh asked with no token kept. Every other error says nothing of it. */
const GONE: ReadonlySet<string> = new Set(['invalid_grant', 'signed_out'])

/** Whether a token answer says the session is over. */
const gone = (answer: TokenAnswer): boolean =>
  answer !== null && 'refused' in answer && GONE.has(answer.refused)

/** The issuer did not answer in a way that says whether the session stands. */
export class OutOfReach extends Error {
  constructor() {
    super('the issuer is out of reach')
  }
}

/** The first wait before a refresh that did not go is tried again, and the longest. */
const RETRY_FIRST_MS = 5000
const RETRY_MOST_MS = 5 * 60_000
const HTTP_TIMEOUT_MS = 10_000

const timeoutSignal = (): AbortSignal | undefined =>
  typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
    ? AbortSignal.timeout(HTTP_TIMEOUT_MS)
    : undefined

/** Bumped whenever a tab signs out so an in-flight refresh can never resurrect REFRESH. */
const epochs = new WeakMap<TabStore, number>()
const epochOf = (store: TabStore): number => epochs.get(store) ?? 0
const bumpEpoch = (store: TabStore): void => {
  epochs.set(store, epochOf(store) + 1)
}

const PENDING = 'localix.web.signin'
const REFRESH = 'localix.web.refresh'
const PROFILE = 'localix.web.profile'

function keptPending(store: TabStore): Pending | null {
  try {
    const kept = JSON.parse(store.getItem(PENDING) ?? 'null') as Partial<Pending> | null
    const fine = [kept?.state, kept?.verifier, kept?.redirect].every((v) => typeof v === 'string')
    return fine && kept ? (kept as Pending) : null
  } catch {
    return null
  }
}

/**
 * Where to send the person to sign in, by `way` when given: what comes back is
 * `AccountSession.returned`'s.
 */
export async function signIn(
  deps: SessionDeps,
  origin: string,
  how: { readonly way?: Way | undefined; readonly quiet?: boolean } = {},
): Promise<string> {
  const { pending, address } = await startSignIn(deps.config, origin, deps, how)
  deps.store.setItem(PENDING, JSON.stringify(pending))
  return address
}

/**
 * Whether a sign-in this tab started waits for its answer: an answer that comes when none waits
 * (an app opened again by the address of an answer already read) is no new sign-in.
 */
export const signInUnderWay = (deps: SessionDeps): boolean => keptPending(deps.store) !== null

/** Forgets what this tab kept of a session it no longer holds (a sign-out before one resumed). */
export function forgetSession(deps: SessionDeps): void {
  bumpEpoch(deps.store)
  deps.store.removeItem(REFRESH)
  deps.store.removeItem(PENDING)
  deps.store.removeItem(PROFILE)
}

/** Who this tab's session is for, as UserInfo said at its sign-in; null when nothing is kept. */
export const keptProfile = (deps: SessionDeps): Profile | null =>
  deps.store.getItem(REFRESH) === null ? null : keptOf(deps.store.getItem(PROFILE))

export class AccountSession {
  private access = ''
  private live = true
  private cancel: () => void = () => undefined
  /** Moment (ms on `deps.now`'s clock) when the current access token should be refreshed. */
  private refreshAtMs = 0
  /** Single in-flight refresh promise shared across concurrent callers. */
  private inFlight: Promise<void> | null = null
  /** How many refreshes in a row did not go: each waits longer before the next. */
  private missed = 0
  private constructor(
    private readonly deps: SessionDeps,
    readonly scope: Scope,
  ) {}

  /**
   * The session the page's address `href` brings back from the issuer, or the one this tab kept,
   * or null when there is neither (or the issuer's answer cannot be read). A forged or refused
   * answer is a `SignInError`; a forged one leaves the sign-in under way for its own answer.
   */
  static async returned(deps: SessionDeps, href: string): Promise<AccountSession | null> {
    const pending = keptPending(deps.store)
    const back = readReturn(href, pending)
    const forged = back !== null && 'refused' in back && back.refused === FORGED
    if (!forged) deps.store.removeItem(PENDING)
    if (back === null) return AccountSession.resumed(deps)
    if ('refused' in back) throw new SignInError(back.refused)
    // `readReturn` gives a code only for the pending sign-in.
    const { redirect, verifier } = pending as Pending
    const exchanged = await post(deps, {
      grant_type: 'authorization_code',
      code: back.code,
      redirect_uri: redirect,
      client_id: deps.config.clientId,
      code_verifier: verifier,
    })
    const refresh = exchanged && 'tokens' in exchanged ? exchanged.tokens.refresh : null
    if (refresh === null)
      throw new SignInError(exchanged && 'refused' in exchanged ? exchanged.refused : 'unreadable')
    deps.store.setItem(REFRESH, refresh)
    // The exchanged token is the issuer's own: the one UserInfo takes. Not answered, the session
    // stands without a name.
    const access = exchanged && 'tokens' in exchanged ? exchanged.tokens.access : ''
    const profile = await askProfile(deps.fetch, deps.config.issuer, access)
    if (profile === null) deps.store.removeItem(PROFILE)
    else deps.store.setItem(PROFILE, JSON.stringify(profile))
    const session = await AccountSession.resumed(deps)
    if (session === null) throw new SignInError('the relay token was refused')
    return session
  }

  /** The session the tab kept, its relay token asked anew; null when none is kept or the issuer
   *  says it is gone. An issuer that does not say (out of reach, busy) is `OutOfReach`: the
   *  token stays kept for the next try. */
  static async resumed(deps: SessionDeps): Promise<AccountSession | null> {
    await namedAgain(deps)
    const answer = await relayToken(deps)
    if (gone(answer)) {
      deps.store.removeItem(REFRESH)
      return null
    }
    if (answer === null || 'refused' in answer) throw new OutOfReach()
    const claims = claimsOf(answer.tokens.access)
    if (claims === null) throw new OutOfReach()
    const { issuer, relay, clientId } = deps.config
    const session = new AccountSession(deps, [issuer, claims.sub, relay, clientId])
    session.took(answer.tokens.access, answer.tokens.expiresIn)
    return session
  }

  /** The relay's access token as it is now. */
  token(): string {
    return this.access
  }

  /** Asks a new token now; the session ends only when the issuer says the grant is gone.
   *  Concurrent callers share one in-flight request so rotating refresh tokens are never spent
   *  twice. */
  refresh(): Promise<void> {
    if (!this.live) return Promise.resolve()
    if (this.inFlight !== null) return this.inFlight
    const run = this.refreshOnce().finally(() => {
      if (this.inFlight === run) this.inFlight = null
    })
    this.inFlight = run
    return run
  }

  /** Refreshes only when no access token is held, a refresh is already under way, or the
   *  scheduled refresh moment has passed (e.g. after device sleep paused timers). */
  refreshIfStale(): Promise<void> {
    if (!this.live) return Promise.resolve()
    if (this.inFlight !== null) return this.inFlight
    if (this.access === '' || this.deps.now() >= this.refreshAtMs) return this.refresh()
    return Promise.resolve()
  }

  private async refreshOnce(): Promise<void> {
    if (!this.live) return
    // An issuer out of reach is an answer of its own: tried again later, the session kept.
    const answer = await relayToken(this.deps).catch((): TokenAnswer => null)
    if (!this.live) return
    if (gone(answer)) return this.ended(true)
    if (answer === null || 'refused' in answer) return this.retryLater()
    this.missed = 0
    this.took(answer.tokens.access, answer.tokens.expiresIn)
    this.deps.refreshed()
  }

  /** Signs out of this tab: the refresh token revoked at the issuer, both tokens forgotten. */
  async signOut(): Promise<void> {
    const kept = this.deps.store.getItem(REFRESH)
    this.ended(false)
    if (kept === null) return
    const body = new URLSearchParams({ token: kept, client_id: this.deps.config.clientId })
    const signal = timeoutSignal()
    // A revocation that fails leaves a token no page holds any more; nothing more to do.
    await this.deps
      .fetch(`${this.deps.config.issuer}/oauth/revoke`, {
        method: 'POST',
        body,
        ...(signal === undefined ? {} : { signal }),
      })
      .catch(() => undefined)
  }

  private took(access: string, expiresIn: number): void {
    this.access = access
    this.refreshAtMs = refreshAt(this.deps.now(), expiresIn)
    this.cancel()
    this.cancel = this.deps.at(this.refreshAtMs, () => void this.refresh())
  }

  /** One more try, after a wait that doubles with each miss (5 s to 5 min): never at once, so
   *  a page woken with no network does not spin against the issuer. */
  private retryLater(): void {
    const wait = Math.min(RETRY_FIRST_MS * 2 ** this.missed, RETRY_MOST_MS)
    this.missed += 1
    this.cancel()
    this.cancel = this.deps.at(this.deps.now() + wait, () => void this.refresh())
  }

  private ended(refused: boolean): void {
    if (!this.live) return
    this.live = false
    bumpEpoch(this.deps.store)
    this.cancel()
    this.access = ''
    this.deps.store.removeItem(REFRESH)
    this.deps.store.removeItem(PROFILE)
    this.deps.signedOut(refused)
  }
}

/** Serializes refresh-token rotation per store so profile recovery and relay refreshes never spend
 *  the same rotating token twice. */
const flights = new WeakMap<TabStore, Promise<TokenAnswer>>()
const naming = new WeakMap<TabStore, Promise<void>>()

async function namedAgain(deps: SessionDeps): Promise<void> {
  const existing = naming.get(deps.store)
  if (existing) return existing
  const kept = deps.store.getItem(REFRESH)
  if (kept === null || keptOf(deps.store.getItem(PROFILE)) !== null) return
  const task = (async () => {
    const under = flights.get(deps.store)
    if (under) await under.catch(() => undefined)
    const epoch = epochOf(deps.store)
    const current = deps.store.getItem(REFRESH)
    if (current === null || keptOf(deps.store.getItem(PROFILE)) !== null) return
    const answer = await post(deps, {
      grant_type: 'refresh_token',
      refresh_token: current,
      client_id: deps.config.clientId,
    }).catch((): TokenAnswer => null)
    if (answer === null || 'refused' in answer || epoch !== epochOf(deps.store)) return
    if (answer.tokens.refresh !== null) deps.store.setItem(REFRESH, answer.tokens.refresh)
    const profile = await askProfile(deps.fetch, deps.config.issuer, answer.tokens.access)
    if (profile !== null && epoch === epochOf(deps.store)) {
      deps.store.setItem(PROFILE, JSON.stringify(profile))
    }
  })().finally(() => naming.delete(deps.store))
  naming.set(deps.store, task)
  return task
}

/** A refresh naming the relay, with the kept refresh token; none kept is a refusal. One at a
 *  time for a store. */
function relayToken(deps: SessionDeps): Promise<TokenAnswer> {
  const under = flights.get(deps.store)
  if (under) return under
  const flight = rotated(deps).finally(() => flights.delete(deps.store))
  flights.set(deps.store, flight)
  return flight
}

async function rotated(deps: SessionDeps): Promise<TokenAnswer> {
  const waitName = naming.get(deps.store)
  if (waitName) await waitName.catch(() => undefined)
  const epoch = epochOf(deps.store)
  const kept = deps.store.getItem(REFRESH)
  if (kept === null) return { refused: 'signed_out' }
  const answer = await post(deps, {
    grant_type: 'refresh_token',
    refresh_token: kept,
    client_id: deps.config.clientId,
    resource: deps.config.relay,
  })
  // The issuer rotates the refresh token: the new one replaces the spent one unless signed out.
  const next = answer && 'tokens' in answer ? answer.tokens.refresh : null
  if (next !== null && epoch === epochOf(deps.store)) deps.store.setItem(REFRESH, next)
  return answer
}

async function post(deps: SessionDeps, form: Record<string, string>): Promise<TokenAnswer> {
  const signal = timeoutSignal()
  const answer = await deps.fetch(`${deps.config.issuer}/oauth/token`, {
    method: 'POST',
    body: new URLSearchParams(form),
    ...(signal === undefined ? {} : { signal }),
  })
  return readTokenAnswer(answer.status, await answer.text())
}
