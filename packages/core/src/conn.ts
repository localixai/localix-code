/**
 * The connection's own facts, apart from what the page shows of it (`ConnectionView`): the process
 * or the stream there is, what is waited for before the next one, and what the host says of its
 * page and network. What follows from them is `due.ts`'s, `alive.ts`'s and `ended.ts`'s.
 */
import type { SessionRow } from '@localix-code/contracts'

/**
 * Why a page out of sight keeps its machine's connection: `host`, an app that lives on behind its
 * window and tells the person what an agent asks; `work`, a phone that keeps a notice of the agents
 * at work; `answer`, the person's answer on a notice, on its way.
 */
export type Hold = 'host' | 'work' | 'answer'

export interface Conn {
  /** Tries since the connection last held: what the next wait climbs from. */
  readonly attempts: number
  /** When the next connection is made, while one is waited for; null while none is. */
  readonly retryAt: number | null
  /** No connection is made before this moment, whatever happens: the relay asked so. */
  readonly floor: number
  /** What a remote connection waits for besides a moment. */
  readonly awaiting: 'token' | null
  /** `initialize` was answered on this process. */
  readonly greeted: boolean
  /** A process runs (spawned and not ended). */
  readonly alive: boolean
  /** The core killed it to start a new one: its end is expected, and nothing it still says counts. */
  readonly replacing: boolean
  /** The session list read so far on this connection, shown whole at its last page (`list.ts`);
   *  null when no read is under way. */
  readonly listStage: readonly SessionRow[] | null
  /** When `initialize` was last answered (ms), while it holds. */
  readonly greetedAt: number | null
  /** The tries a connection had climbed to when it was last greeted. */
  readonly climbed: number
  /** When the current connection process started (ms), for handshake liveness bounds. */
  readonly spawnedAt: number | null
  /** Local restart backoff ran out: a later return may try again. */
  readonly exhausted: boolean
  /** When the daemon was last heard, whatever it said. */
  readonly heardAt: number
  /** When a message of the person's went out with nothing heard since; null otherwise. */
  readonly saidAt: number | null
  /** Much of what was said still waits to go: an answer comes only behind it (`moved`). */
  readonly busy: boolean
  /** When a doubted connection must have answered (`alive.ts`), or null while none is. */
  readonly doubted: number | null
  /** When the doubt was asked. */
  readonly askedAt: number | null
  /** The machine is reached over a network (the relay), not on this computer. */
  readonly far: boolean
  /** The page is before the person. */
  readonly shown: boolean
  /** Whether the host says the network is there. */
  readonly online: boolean
  /** When the page came back or its network changed: an end that follows is of the time away. */
  readonly returnedAt: number | null
  /** Why the connection is kept while the page is hidden. */
  readonly holds: readonly Hold[]
  /** Since when a connection that mends itself is down; null while it is up. */
  readonly downAt: number | null
  /** Down so long that what held it for the hidden page let go, until the page is shown. */
  readonly released: boolean
  /** Streams that broke off, or failures of the page's store, in a row with none that held. */
  readonly breaks: number
  /** When streams broke off lately, the newest last: a break every minute is no accident either. */
  readonly broke: readonly number[]
  /** Tokens the relay refused in a row. */
  readonly refused: number
  /** The host's last random draw in [0, 1). */
  readonly chance: number
  /** The moment the one timer is armed for (`due.ts`). */
  readonly armed: number | null
}

export const FIRST_CONN: Conn = {
  attempts: 0,
  retryAt: null,
  floor: 0,
  awaiting: null,
  greeted: false,
  alive: false,
  replacing: false,
  listStage: null,
  greetedAt: null,
  climbed: 0,
  spawnedAt: null,
  exhausted: false,
  heardAt: 0,
  saidAt: null,
  busy: false,
  doubted: null,
  askedAt: null,
  far: false,
  shown: true,
  online: true,
  returnedAt: null,
  holds: [],
  downAt: null,
  released: false,
  breaks: 0,
  broke: [],
  refused: 0,
  chance: 0,
  armed: null,
}
