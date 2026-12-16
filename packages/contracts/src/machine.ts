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

/** What the machine says of itself to any device (`_ai.localix/machine/info`): its system, its
 *  names and its size. Null until it answered on this link. */
export interface SystemView {
  /** What the person calls the machine. */
  readonly name: string
  readonly hostname: string
  /** The system (`darwin`, `linux`, `android`) and its own name for its release, when it said. */
  readonly os: string
  readonly osName: string | null
  readonly arch: string
  readonly cpus: number
  /** Its memory, in bytes. */
  readonly memory: number
  /**
   * The person's home folder, said to a device that may read files there; null to any other, or
   * from a localixd that does not say it. A browser's folder browser starts there.
   */
  readonly home: string | null
}

/** What a device may do on a machine, as a person gives it, each localixd's profile of that name:
 *  see (`viewer`), work in the projects (`work`), or run the machine too (`owner`). */
export const DEVICE_ROLES = ['viewer', 'work', 'owner'] as const
export type DeviceRole = (typeof DEVICE_ROLES)[number]

/** One device the machine lets in, as `_ai.localix/devices/list` lists it. */
export interface DeviceRow {
  readonly id: string
  readonly name: string
  /** The profile its grant extends (`owner`, `full`, `chat`…). */
  readonly profile: string
  /** Its key's fingerprint, for a device paired by a key; null for the machine's own. */
  readonly fingerprint: string | null
  /** When it was paired and last came (ISO), when the machine said. */
  readonly created: string | null
  readonly lastSeen: string | null
}

/**
 * A device asking this machine's owner for what its grant leaves to them
 * (`_ai.localix/access/ask`): a browser of the account asking for a shell. `id` is the ask's, for
 * the answer; `capability` is localixd's word for it (`terminals.shell`); `folder` the folder it
 * is for, when it names one.
 */
export interface AccessAskView {
  readonly id: string
  readonly device: string
  readonly capability: string
  readonly folder: string | null
}

/** The machine's devices while a screen shows them: not read yet, or its rows; and what a device
 *  asks of the owner now, wherever the person is. */
export interface DevicesView {
  /** Whether the list was read on this link: until then nothing is said of the devices. */
  readonly read: boolean
  readonly devices: readonly DeviceRow[]
  readonly asks: readonly AccessAskView[]
}

export const NO_DEVICES: DevicesView = { read: false, devices: [], asks: [] }

export const DEVICE_INTENT_NAMES = ['devices.read', 'devices.revoke', 'devices.answer'] as const

/** The person's answer to a device's ask: this one time, while the asking device stays connected,
 *  for good (localixd keeps it), or no. */
export const ACCESS_ANSWERS = ['once', 'connection', 'always', 'deny'] as const
export type AccessAnswer = (typeof ACCESS_ANSWERS)[number]

export type DeviceIntent =
  /** The machine's devices are read again (`_ai.localix/devices/list`): a screen shows them. */
  | { readonly type: 'devices.read' }
  /** A device of the machine loses its access (`_ai.localix/devices/revoke`). */
  | { readonly type: 'devices.revoke'; readonly device: string }
  /** The person's answer to a device's ask (`AccessAnswer`). */
  | { readonly type: 'devices.answer'; readonly ask: string; readonly answer: AccessAnswer }
