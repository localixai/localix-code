/**
 * The account's computers (TERM-150): the relay's row for each machine of the account, which
 * outlives its link (the server's `docs/RELAY.md`, "Computers"), read strictly at the edge, and
 * the one model of a computer's state every screen draws from it. A computer is ready (online,
 * remote access on), has its remote access turned off on itself, is offline since a moment, needs
 * a newer Localix Code than the one it runs, or (a machine that admits by the account's log) waits
 * for this device to be let in, or did not let it in. The words for each are the ui's.
 */
import type { Decoder } from './decode.ts'
import { array, boolean, fields, number, oneOf, orNull, string } from './decode.ts'

export const COMPUTER_PLATFORMS = ['macos', 'linux', 'windows', 'android'] as const
/** What a computer runs on, as it said; null when it did not. */
export type ComputerPlatform = (typeof COMPUTER_PLATFORMS)[number]

export const ADMISSIONS = ['account', 'log'] as const
/**
 * How a computer lets the account's devices in: `account`, every device signed in to the same
 * account; `log`, only the devices the account's trust log holds (every machine released before
 * this, and a person's own choice), each let in once by a code.
 */
export type Admission = (typeof ADMISSIONS)[number]

/** A computer of the account, as the relay lists it. */
export interface Computer {
  /** Its device id: 32 lower-case hex characters. */
  readonly device: string
  readonly name: string
  readonly hostname: string
  readonly platform: ComputerPlatform | null
  /** The version of Localix Code's engine it runs. */
  readonly version: string
  readonly admission: Admission
  /** Whether its remote access is on, as it last said. */
  readonly remote: boolean
  /** Whether its link to the relay is held now. */
  readonly online: boolean
  /** Unix seconds its link was last held. */
  readonly seen: number
  /** Its Noise key (base64url), only while online: what a device seals its stream to. */
  readonly noise: string | null
  /** Unix seconds its link came, only while online. */
  readonly since: number | null
}

/** Whether `id` is a device id: 32 lower-case hex characters. */
export const isDeviceId = (id: string): boolean => /^[0-9a-f]{32}$/.test(id)

/** A platform the relay names, or null for one it did not say or a word this page does not know. */
const platformOf = (value: unknown): ComputerPlatform | null => oneOf(COMPUTER_PLATFORMS)(value)

const ROW = fields({
  device: string,
  name: string,
  hostname: string,
  version: string,
  admission: oneOf(ADMISSIONS),
  remote: boolean,
  online: boolean,
  seen: number,
})

/** One row of the relay's list, or null when it does not hold together. */
const computerOf: Decoder<Computer> = (input) => {
  const row = ROW(input)
  if (row === null || !isDeviceId(row.device)) return null
  const more = input as Readonly<Record<string, unknown>>
  const noise = orNull(string)(more['noise'] ?? null)
  const since = orNull(number)(more['since'] ?? null)
  return { ...row, platform: platformOf(more['platform']), noise, since }
}

/** The computers of the relay's answer, or null when it is not a list of them. */
export function readComputers(text: string): readonly Computer[] | null {
  let value: unknown
  try {
    value = JSON.parse(text) as unknown
  } catch {
    return null
  }
  return array(computerOf)(value)
}

export const COMPUTER_STATES = [
  'ready',
  'remote_off',
  'offline',
  'needs_update',
  'joining',
  'not_let_in',
] as const
export type ComputerStateKind = (typeof COMPUTER_STATES)[number]

/** A computer's state as another device of the account sees it. */
export type ComputerState =
  | { readonly kind: 'ready' }
  | { readonly kind: 'remote_off' }
  /** `seen`: when its link was last held, ms since the epoch; null where it was never said. */
  | { readonly kind: 'offline'; readonly seen: number | null }
  | { readonly kind: 'needs_update' }
  /** A machine that admits by the log: this device's request to be let in is out. */
  | { readonly kind: 'joining' }
  /** A machine that admits by the log: this device was not let in. */
  | { readonly kind: 'not_let_in' }

/** Whether a computer in each state answers now: only a ready one can be used. */
const ANSWERS: { readonly [K in ComputerStateKind]: boolean } = {
  ready: true,
  remote_off: false,
  offline: false,
  needs_update: false,
  joining: false,
  not_let_in: false,
}

/** Whether a computer in `state` can be used now; a machine with no state (one the page reaches
 *  by itself, not through the account's list) answers for itself. */
export const answersNow = (state: ComputerState | undefined): boolean =>
  state === undefined || ANSWERS[state.kind]

/** Where this device's own request to be let in by the account's log stands; null: none out. */
export type Joining = 'asking' | 'refused' | null

/** What the page knows of a computer beyond its row. */
export interface ComputerFacts {
  /** Where this device's request to the account's log stands. */
  readonly joining: Joining
  /** Its connection said it runs a version older than this page speaks. */
  readonly tooOld: boolean
}

/** Whether a computer of each admission waits on this device's own request to the log. */
const BY_LOG: { readonly [A in Admission]: boolean } = { account: false, log: true }

/** Whether `computer` lets in only the devices the account's log holds. */
export const admitsByLog = (computer: Pick<Computer, 'admission'>): boolean =>
  BY_LOG[computer.admission]

/** What the request to the log makes of a computer that is otherwise ready. */
const JOINING: { readonly [J in Exclude<Joining, null>]: ComputerState } = {
  asking: { kind: 'joining' },
  refused: { kind: 'not_let_in' },
}

/** The state of `computer`, from its row and what the page knows of it. */
export function computerState(computer: Computer, facts: ComputerFacts): ComputerState {
  if (!computer.online && !computer.remote) return { kind: 'remote_off' }
  if (!computer.online)
    return { kind: 'offline', seen: computer.seen > 0 ? computer.seen * 1000 : null }
  if (facts.tooOld) return { kind: 'needs_update' }
  if (admitsByLog(computer) && facts.joining !== null) return JOINING[facts.joining]
  return { kind: 'ready' }
}
