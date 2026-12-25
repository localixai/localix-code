/**
 * The machines a page holds open, one host each by account and machine (TERM-118 E5.4): their
 * state, cursors, timer and connection are each their own, so one machine dropping, retrying or
 * being removed leaves the others as they are. Choosing another machine closes none; an account
 * signed out of closes every host of it. What the page hears of itself and its network goes to every
 * host;
 * a fresh token only to its account's. A machine reached with no account (a server of the phone
 * the app runs with none) is held under no account: it hears the page, never a token.
 */
import type { Hold, PageMoment } from '@localix-code/runtime'
import { presenceOf } from '@localix-code/runtime'
import type { Scope } from '@localix-code/transport-relay'

import type { MachineClient } from './relay-host.ts'

/** An account's scope as one key: issuer, subject, relay and client, none holding a NUL. No
 *  account is the empty key, which no scope's four parts joined make. */
const accountKey = (scope: Scope | null): string => (scope === null ? '' : scope.join('\u0000'))

interface Held {
  readonly account: string
  readonly host: MachineClient
}

/** The page's machines as a window joins them, held under its account's `scope` (null: none). */
export interface Hub {
  readonly machines: Machines
  readonly scope: Scope | null
}

/** Maximum number of warm machine connections kept simultaneously in the LRU pool. */
const MAX_WARM_MACHINES = 6

export class Machines {
  private readonly held = new Map<string, Held>()
  /** The page as it last told of itself, and what keeps its connections: said to each new host. */
  private page: PageMoment | null = null
  private readonly keeping = new Set<Hold>()

  constructor(private readonly maxWarm: number = MAX_WARM_MACHINES) {}

  /** The host of `machine` in `scope`'s account (null: none): the one held, or one `open` makes. */
  host(scope: Scope | null, machine: string, open: () => MachineClient): MachineClient {
    const account = accountKey(scope)
    const key = `${account}\u0000${machine}`
    const held = this.held.get(key)
    if (held) {
      // Touch for MRU ordering so frequently switched machines stay warm.
      this.held.delete(key)
      this.held.set(key, held)
      return held.host
    }
    const host = open()
    this.held.set(key, { account, host })
    if (this.page !== null) this.tell(host, { ...this.page, away: 0, moved: false }, true)
    for (const why of this.keeping) host.hostEvent({ kind: 'holds', why, on: true })
    while (this.held.size > this.maxWarm) {
      const oldestKey = this.held.keys().next().value
      if (oldestKey === undefined || oldestKey === key) break
      const evicted = this.held.get(oldestKey)
      this.held.delete(oldestKey)
      if (evicted) void evicted.host.close().catch(() => undefined)
    }
    return host
  }

  /** Marks `machine` in `scope`'s account as most recently used without creating a host. */
  touch(scope: Scope | null, machine: string): void {
    const key = `${accountKey(scope)}\u0000${machine}`
    const held = this.held.get(key)
    if (!held) return
    this.held.delete(key)
    this.held.set(key, held)
  }

  /** Closes and drops `machine` in `scope`'s account when a window pool evicts it. */
  evict(scope: Scope | null, machine: string): void {
    const key = `${accountKey(scope)}\u0000${machine}`
    const evicted = this.held.get(key)
    if (!evicted) return
    this.held.delete(key)
    void evicted.host.close().catch(() => undefined)
  }

  /** The page came or went, or its network did: every host hears it, and the one used last that it
   *  is the one the page shows. */
  presence(moment: PageMoment): void {
    this.page = moment
    const front = [...this.held.keys()].at(-1)
    for (const [key, { host }] of this.held) this.tell(host, moment, key === front)
  }

  private tell(host: MachineClient, moment: PageMoment, front: boolean): void {
    host.hostEvent({ ...presenceOf(moment), front })
  }

  /** Something keeps the connections of a page out of sight, or keeps them no longer. */
  holds(why: Hold, on: boolean): void {
    if (on) this.keeping.add(why)
    else this.keeping.delete(why)
    for (const { host } of this.held.values()) host.hostEvent({ kind: 'holds', why, on })
  }

  /** A fresh token for `scope`'s account: its hosts that waited for one connect again. */
  tokenRefreshed(scope: Scope): void {
    const account = accountKey(scope)
    for (const held of this.held.values())
      if (held.account === account) held.host.hostEvent({ kind: 'token' })
  }

  /** Signed out of `scope`'s account: every host of it is closed and let go. */
  async signedOut(scope: Scope): Promise<void> {
    const account = accountKey(scope)
    const gone = [...this.held].filter(([, held]) => held.account === account)
    for (const [key] of gone) this.held.delete(key)
    await Promise.all(gone.map(([, held]) => held.host.close()))
  }
}
