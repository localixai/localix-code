/**
 * The daemon itself as the localixd screen shows it: what it says of itself
 * (`_ai.localix/daemon/info`), and its own log, read and followed while the screen asks for it
 * (`_ai.localix/daemon/logs`, `daemon/logs/follow`, `daemon/log`). Plain data the core fills.
 */

/** What localixd says of itself; null until it has answered on this link. */
export interface MachineView {
  readonly version: string
  /** When it started (ISO), for its uptime. */
  readonly startedAt: string
  readonly protocol: number
  readonly pid: number
  /** Its own folder: store, keys and logs. */
  readonly folder: string
  readonly logFile: string | null
  /** Where it listens: the socket (or pipe) and a TCP address, each null when there is none. */
  readonly socket: string | null
  readonly tcp: string | null
  readonly store: { readonly format: number; readonly bytes: number }
  /** Its link to Remote: off, up or down (a state not known is shown as it came), and where to. */
  readonly link: { readonly state: string; readonly url: string | null } | null
  /** Its program, and whether it sits in its own folder (`own`, it updates itself) or not. */
  readonly program: { readonly path: string; readonly place: string }
  /** Whether it can restart itself (`localixd serve`, not on Windows). */
  readonly restartable: boolean
}

/** One line of its log: a written event with its fields, or a line kept as text. */
export interface LogLineView {
  readonly at: string | null
  /** `warn`, `info`, `debug`, or as it came; null for a line kept as text. */
  readonly level: string | null
  /** The event (`socket.listening`), or the line itself when it was not one. */
  readonly event: string
  readonly fields: Readonly<Record<string, string>>
}

/** The last lines that fit, the newest last. */
export const LOG_LINES_KEPT = 500

/** The log while the screen follows it: off, or its lines and how many went unseen. */
export interface LogView {
  readonly following: boolean
  readonly lines: readonly LogLineView[]
  readonly missed: number
}

export const NO_LOG: LogView = { following: false, lines: [], missed: 0 }
