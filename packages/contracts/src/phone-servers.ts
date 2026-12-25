/**
 * The servers a phone runs for itself, as the page holds them: a server's phase, its setup's steps
 * and what it holds. Which agents work in a server is localixd's to say, as on any computer. Plain
 * data the host reads once at its edge from the app's shell; the ui draws it and acts through
 * `PhoneServers`, the host's port.
 */

export const PHONE_PHASES = [
  'stopped',
  'installing',
  'starting',
  'running',
  'stopping',
  'failed',
] as const
/** Where a server is. */
export type PhonePhase = (typeof PHONE_PHASES)[number]

export const PHONE_STEPS = ['system', 'localixd', 'setup', 'cli', 'start'] as const
type PhoneStepKind = (typeof PHONE_STEPS)[number]

export const PHONE_STEP_STATES = ['waiting', 'running', 'done', 'failed'] as const
type PhoneStepState = (typeof PHONE_STEP_STATES)[number]

/** One step of a setup. */
export interface PhoneStep {
  readonly step: PhoneStepKind
  readonly label: string
  readonly state: PhoneStepState
  /** Its share done, 0 to 1, when known. */
  readonly done: number | null
  /** What it does now. */
  readonly detail: string | null
  /** Why it failed. */
  readonly why: string | null
}

/** A setup's steps and the share of the whole done. */
export interface PhoneJob {
  readonly steps: readonly PhoneStep[]
  readonly share: number
}

/** The versions a server holds; one not known is null. */
export interface PhoneVersions {
  readonly ubuntu: string | null
  readonly node: string | null
  readonly localixd: string | null
}

/** A server on this phone. */
export interface PhoneServer {
  readonly id: string
  readonly name: string
  readonly phase: PhonePhase
  readonly why: string | null
  readonly job: PhoneJob | null
  /** Whether its system, localixd and this app's access are in place. */
  readonly installed: boolean
  readonly versions: PhoneVersions
}

/** The servers of this phone, as the host keeps them, and what a person does to one. */
export interface PhoneServers {
  readonly subscribe: (listener: () => void) => () => void
  readonly snapshot: () => readonly PhoneServer[]
  /** Makes a server and begins its setup; the server as it then is. */
  readonly create: () => Promise<PhoneServer>
  readonly start: (id: string) => Promise<void>
  readonly stop: (id: string) => Promise<void>
  /** Takes every step again; the person's own files stay. */
  readonly repair: (id: string) => Promise<void>
  /** Lets the person's other devices reach it, or no longer. */
  readonly remote: (id: string, on: boolean) => Promise<void>
  readonly rename: (id: string, name: string) => Promise<void>
  /** Removes it with all it holds; how many bytes that freed. */
  readonly remove: (id: string) => Promise<number>
  /** The bytes it takes. */
  readonly size: (id: string) => Promise<number>
}
