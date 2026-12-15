/**
 * A trust log as a device keeps it (localixd `docs/trust.md`): its entries in order and the
 * state they give. It grows only by continuations: an entry after the head, or a relay's page
 * whose entries chain onto it. A shorter history, another history at the same place or another
 * log is a conflict, kept for a person to settle, never taken: so a relay cannot roll a page's
 * log back or show it a second history.
 */
import type { Crypto } from '../crypto/port.ts'
import type { Entry } from './entry.ts'
import type { State } from './state.ts'
import { Refused, apply } from './state.ts'

/** Where a log stands: its id (none before its first entry), its last `seq` and hash. */
export interface Head {
  readonly log: string | null
  readonly seq: bigint
  readonly head: string
}

export type ConflictKind = 'shorter' | 'other_log' | 'forked' | 'refused'

export class Conflict extends Error {
  constructor(
    readonly kind: ConflictKind,
    readonly refused?: Refused,
  ) {
    super(refused ? `a conflict: ${refused.message}` : `a conflict: ${kind}`)
  }
}

/** How a peer's head stands to ours. */
export type Standing = 'same' | 'behind' | 'ahead' | 'split'

export const NO_HEAD: Head = { log: null, seq: 0n, head: '0'.repeat(64) }

export class Log {
  private constructor(
    readonly entries: readonly Entry[],
    readonly state: State | null,
  ) {}

  static readonly empty = new Log([], null)

  /** The log of `entries` from the first, every one checked. */
  static async of(crypto: Crypto, entries: readonly Entry[]): Promise<Log> {
    let log = Log.empty
    for (const entry of entries) log = await log.append(crypto, entry)
    return log
  }

  get head(): Head {
    return this.state
      ? { log: this.state.log, seq: this.state.seq, head: this.state.head }
      : NO_HEAD
  }

  get seq(): bigint {
    return this.state?.seq ?? 0n
  }

  hashAt(seq: bigint): string | null {
    return seq < 1n ? null : (this.entries[Number(seq - 1n)]?.hash ?? null)
  }

  /** The log with `entry` after its head. */
  async append(crypto: Crypto, entry: Entry): Promise<Log> {
    try {
      return new Log([...this.entries, entry], await apply(crypto, this.state, entry))
    } catch (error) {
      if (error instanceof Refused) throw new Conflict('refused', error)
      throw error
    }
  }

  /** The log grown by a relay's page that says it ends at `said`: the entries we hold must be
   *  the same, the new ones must chain on, and the page's end must be what it says. */
  async sync(crypto: Crypto, said: Head, entries: readonly Entry[]): Promise<Log> {
    if (said.seq < this.seq) throw new Conflict('shorter')
    if (this.state && said.log !== null && said.log !== this.state.log)
      throw new Conflict('other_log')
    let next = new Log(this.entries, this.state)
    for (const entry of entries) {
      const held = next.hashAt(entry.seq)
      if (held === null) next = await next.append(crypto, entry)
      else if (held !== entry.hash) throw new Conflict('forked')
    }
    if (next.seq === said.seq && next.head.head !== said.head) throw new Conflict('forked')
    return next
  }

  /** How `peer`'s head stands to ours: behind it, ahead, the same, or on another history. */
  standing(peer: Head): Standing {
    const ours = this.head
    if (ours.log !== null && peer.log !== null && ours.log !== peer.log) return 'split'
    if (ours.log === null && peer.log !== null) return 'behind'
    if (peer.log === null && ours.seq > 0n) return 'ahead'
    if (peer.seq > ours.seq) return 'behind'
    if (peer.seq === 0n && ours.seq === 0n) return 'same'
    const held = this.hashAt(peer.seq)
    if (held !== peer.head) return 'split'
    return peer.seq === ours.seq ? 'same' : 'ahead'
  }
}
