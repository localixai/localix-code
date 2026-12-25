/** What a connection to a machine is made with (`connection.ts`): the machine, the way and the
 *  account, and who is told as it goes. */
import type { Streams } from '../channels/streams.ts'
import type { Moved } from './moving.ts'
import type { Given, Reach } from './relay.ts'
import type { Scope } from './store.ts'

/** Which machine a page reaches, through which relay, as which account's device. */
export interface Target {
  readonly reach: Reach
  readonly scope: Scope
  /** The machine's device id in the account's log. */
  readonly machine: string
  /** This computer's own port to try before the relay (`LOCAL_ADDRESS`), or none. */
  readonly local: string | null
  /** The machine admits every device of its account (TERM-150): its Noise key (base64url) as
   *  the relay's list of computers gives it; none: it admits by the log. A key that is not the
   *  one the page's kept log holds for the machine is refused. */
  readonly byAccount?: { readonly noise: string }
  /** Told how many bytes of what was sent still wait to go, as each message joins them and each
   *  record leaves: a long message's progress, since the machine grants room as it takes it. */
  readonly leaving?: (left: number) => void
  /** Told that bytes move with no whole message to show for it (`moving.ts`). */
  readonly moved?: (moved: Moved) => void
  /** The byte streams this connection carries (`channels/streams.ts`): given the connection once it
   *  stands, and ended with it. */
  readonly streams?: Streams
  /** The ticket asked before this attempt (`ticket-ahead.ts`); none, it is asked now. */
  readonly ahead?: Promise<Given> | null
}
