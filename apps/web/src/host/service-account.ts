/**
 * The Web's account through Localix Code's session service (the server's `docs/SESSION.md`),
 * behind the gate's port (`account-port.ts`): the page holds no token, and nothing of the session
 * is kept in its storage. Who is signed in is asked at each load (`GET /auth/session`); Sign In is
 * a navigation to the service, which comes back to the page's own path; its answer, when it
 * failed, is read once from the address. The relay is reached through the service's asks
 * (`sessionAsks`), whose ticket carries the digest the device's proof is signed over. Any ask
 * answered `401` ends the session in the page; out of reach (`503`, the relay's `502`, the network)
 * keeps it, for the gate's and the connection's own ways of trying again. While a socket to a
 * machine is open, its deadline is kept (`service-keep.ts`).
 */
import type { Computer } from '@localix-code/contracts'
import { readComputers } from '@localix-code/contracts'
import type { Scope, SessionAsks } from '@localix-code/transport-relay'
import { RelayError, sessionAsks } from '@localix-code/transport-relay'

import type { Way } from './account-config.ts'
import type { AccountWay, SignedIn, Watched, WayHooks } from './account-port.ts'
import { SignInError } from './account-port.ts'
import type { Profile } from './profile.ts'
import { Keeper } from './service-keep.ts'
import type { SessionAnswer } from './service-session.ts'
import { ownReturn, readSession, signInAddress, signInAnswer } from './service-session.ts'

export interface ServiceDeps {
  readonly fetch: typeof fetch
  /** Where the service answers under the page's origin (`serviceBase`). */
  readonly base: string
  readonly ways: readonly Way[]
  /** The page's address now: the path a sign-in comes back to is taken from it. */
  readonly here: () => string
  /** The page's own folder, the path to come back to when its own cannot be sent. */
  readonly home: string
  readonly now: () => number
  /** Runs `run` once at `at` (ms on `now`'s clock); returns how to call it off. */
  readonly at: (at: number, run: () => void) => () => void
  /** This page's own device id in the account `scope`. */
  readonly device: (scope: Scope) => Promise<string>
  readonly hooks: WayHooks
}

/** Why an answer of the service could not be read: out of reach, as the gate reads it. */
class Unreadable extends Error {
  constructor() {
    super('the session service gave an answer the page does not read')
  }
}

/** Whether an ask was answered that the session is gone. */
const signedOut = (error: unknown): boolean => error instanceof RelayError && error.status === 401

/** A signed-in session of the service, and the asks it is reached by. */
class ServiceSession {
  readonly scope: Scope
  readonly keeper: Keeper
  private live = true

  constructor(
    private readonly deps: ServiceDeps,
    private readonly asks: SessionAsks,
    readonly answer: Extract<SessionAnswer, { signedIn: true }>,
    /** The session ended in the page, however it ended. */
    private readonly gone: () => void,
  ) {
    this.scope = [answer.issuer, answer.sub, answer.relay, answer.client]
    this.keeper = new Keeper({
      now: deps.now,
      at: deps.at,
      keep: async () => this.watched(this.asks.keep(await deps.device(this.scope))),
      lapsed: () => this.live && deps.hooks.refreshed(),
    })
  }

  /** Ends the session in the page; `told`: the service said so (any ask's 401). */
  end(told: boolean): void {
    if (!this.live) return
    this.live = false
    this.keeper.stop()
    this.gone()
    if (told) this.deps.hooks.signedOut(true)
  }

  /** An ask, its 401 heard as the session's end. */
  watched<T>(ask: Promise<T>): Promise<T> {
    return ask.catch((error: unknown) => {
      if (signedOut(error)) this.end(true)
      throw error
    })
  }

  signed(): SignedIn {
    const asks = this.asks
    const relay = this.answer.relay
    // What the transport asks goes through here, so its 401 ends the session too.
    const account = {
      log: (after: bigint) => this.watched(asks.log(after)),
      ticket: (purpose: Parameters<SessionAsks['ticket']>[0]) => this.watched(asks.ticket(purpose)),
    }
    return {
      scope: this.scope,
      relay,
      reach: () => ({ relay, account }),
      computers: () => this.computers(),
      watch: (wait, signal) => this.watch(wait, signal),
      forget: (device) => this.watched(asks.forget(device)),
      refresh: () => {
        this.keeper.wake()
        return this.watched(this.asks.session()).then(
          () => {
            if (this.live) this.deps.hooks.refreshed()
          },
          () => undefined,
        )
      },
      opened: () => this.keeper.opened(),
      // Asked first: only the service's answer ends the session here. One that does not come
      // leaves it as it was, and the caller says so; its 401 is a session gone already.
      signOut: async () => {
        await asks.signOut().catch((error: unknown) => {
          if (!signedOut(error)) throw error
        })
        this.end(false)
      },
    }
  }

  /** The account's computers read now or held until they change; a 401 is the session gone,
   *  told as any ask's is. */
  private async watch(wait: string | null, signal: AbortSignal): Promise<Watched> {
    const seen = await this.watched(this.asks.seen(wait, signal)).catch((error: unknown) => {
      if (signedOut(error)) return 'ended' as const
      throw error
    })
    if (seen === 'ended') return seen
    if (seen.text === null) return { computers: null, revision: seen.revision }
    const computers = readComputers(seen.text)
    if (computers === null) throw new Unreadable()
    return { computers, revision: seen.revision }
  }

  /** The account's computers; a 401 is the session gone, told as any ask's is (a list read
   *  again after the gate opened hears it there alone). */
  private async computers(): Promise<readonly Computer[] | 'ended'> {
    const text = await this.watched(this.asks.computers()).catch((error: unknown) => {
      if (signedOut(error)) return 'ended' as const
      throw error
    })
    if (text === 'ended') return text
    const computers = readComputers(text)
    if (computers === null) throw new Unreadable()
    return computers
  }
}

/** The Web's way in through the session service. */
export function serviceWay(deps: ServiceDeps): AccountWay {
  let profile: Profile | null = null
  let held: ServiceSession | null = null
  const asks = sessionAsks({
    fetch: deps.fetch,
    base: deps.base,
    told: (deadline) => held?.keeper.told(deadline),
  })
  return {
    ways: deps.ways,
    signIn: (how) =>
      Promise.resolve(signInAddress(deps.base, ownReturn(deps.here(), deps.home), how)),
    returned: async (href) => {
      const refused = signInAnswer(href)
      if (refused !== null) throw new SignInError(refused)
      const answer = readSession(await asks.session())
      if (answer === null) throw new Unreadable()
      held?.end(false)
      if (!answer.signedIn) return null
      profile = answer.profile
      const session = new ServiceSession(deps, asks, answer, () => {
        if (held === session) {
          held = null
          profile = null
        }
      })
      held = session
      return session.signed()
    },
    // The flow is the service's, in its own cookie: an answer the address carries is the one.
    underWay: () => true,
    profile: () => profile,
    forget: () => held?.end(false),
  }
}
