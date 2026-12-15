/**
 * The servers a phone runs for itself (TERM-120), as the page holds them: a server's phase, its
 * install's steps, what it holds and what is newer for it, the agents and keys a new one may take,
 * and an address one asked the phone's browser to open. Plain data the host reads once at its edge
 * from the app's shell (the phone plugin's `local://server` events and `local_*` answers); the ui
 * draws it and acts through `PhoneServers`, the host's port. Where the app runs no server (a
 * browser, a computer) there is no port and nothing of it shows.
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

export const PHONE_AGENTS = ['claude', 'codex', 'llx'] as const
/** An agent a server may hold. */
export type PhoneAgent = (typeof PHONE_AGENTS)[number]

export const PHONE_STEPS = [
  'ubuntu',
  'tools',
  'node',
  'localixd',
  'copy',
  'setup',
  'agent',
  'check',
  'start',
  'update-system',
  'update-node',
  'update-localixd',
  'update-agent',
] as const
export type PhoneStepKind = (typeof PHONE_STEPS)[number]

export const PHONE_STEP_STATES = ['waiting', 'running', 'done', 'failed'] as const
export type PhoneStepState = (typeof PHONE_STEP_STATES)[number]

/** One step of an install. */
export interface PhoneStep {
  readonly step: PhoneStepKind
  readonly agent: PhoneAgent | null
  readonly label: string
  readonly state: PhoneStepState
  /** Its share done, 0 to 1, when known. */
  readonly done: number | null
  /** What it does now. */
  readonly detail: string | null
  /** Why it failed. */
  readonly why: string | null
}

/** An install's steps and the share of the whole done. */
export interface PhoneJob {
  readonly steps: readonly PhoneStep[]
  readonly share: number
}

/** What a server holds (its `versions.json`); a version it does not know is null. */
export interface PhoneVersions {
  readonly ubuntu: string | null
  readonly node: string | null
  readonly localixd: string | null
  /** The revision of the system's packages. */
  readonly system: string | null
  readonly agents: Readonly<Partial<Record<PhoneAgent, string>>>
  /** The last localixd tried and taken back, and why. */
  readonly refused: { readonly version: string; readonly why: string } | null
}

export const PHONE_LAYERS = ['system', 'node', 'localixd', 'agent'] as const
/** A layer of a server an update brings in. */
export type PhoneLayer = (typeof PHONE_LAYERS)[number]

/** One layer with a newer version. */
export interface PhoneAvailable {
  readonly layer: PhoneLayer
  readonly agent: PhoneAgent | null
  readonly from: string | null
  readonly to: string
  /** What the server holds is below the lowest safe version. */
  readonly urgent: boolean
  /** This localixd was tried on the server and taken back; only a tap tries it again. */
  readonly refused: boolean
}

/** What is newer for a server. */
export interface PhoneOffer {
  readonly layers: readonly PhoneAvailable[]
  readonly urgent: boolean
}

/** A server on this phone. */
export interface PhoneServer {
  readonly id: string
  readonly name: string
  readonly agents: readonly PhoneAgent[]
  readonly port: number | null
  readonly phase: PhonePhase
  readonly why: string | null
  readonly job: PhoneJob | null
  /** Whether its system, localixd and its access are in place. */
  readonly installed: boolean
  readonly versions: PhoneVersions
  readonly offer: PhoneOffer
  /** An update waits for the server to be idle (no turn in flight). */
  readonly waiting: boolean
}

/** What a new server downloads, the agents and the keys offered. */
export interface PhoneCatalog {
  /** Bytes of the system a new server downloads before its agents. */
  readonly base: number
  /** The prepared system is on the phone: a new server copies it and downloads none of `base`. */
  readonly ready: boolean
  readonly agents: readonly {
    readonly id: PhoneAgent
    readonly label: string
    readonly megabytes: number
  }[]
  readonly keys: readonly { readonly name: string; readonly label: string }[]
}

/** An address a server asked the phone's browser to open. */
export interface PhoneOpened {
  readonly id: string
  readonly url: string
}

/** What an update of a server brings in: everything, the system, localixd, or one agent. */
export type PhoneUpdateLayer = 'all' | 'system' | 'localixd' | PhoneAgent

/** The servers as the page holds them. */
export interface PhoneServersState {
  readonly servers: readonly PhoneServer[]
}

/**
 * The host's port to the servers this phone runs: the list and its changes, and what a person
 * does to one. Each act answers once the shell took it; what follows (an install's steps, a start)
 * comes as the server's changes.
 */
export interface PhoneServers {
  readonly subscribe: (listener: () => void) => () => void
  readonly snapshot: () => PhoneServersState
  readonly catalog: () => Promise<PhoneCatalog | null>
  readonly create: (name: string, agents: readonly PhoneAgent[]) => Promise<PhoneServer | null>
  readonly start: (id: string) => Promise<void>
  readonly stop: (id: string) => Promise<void>
  readonly repair: (id: string) => Promise<void>
  /** Brings an update's `layer` in on server `id`; its steps are told as an install's. */
  readonly update: (id: string, layer: PhoneUpdateLayer) => Promise<void>
  readonly rename: (id: string, name: string) => Promise<void>
  readonly addAgents: (id: string, agents: readonly PhoneAgent[]) => Promise<void>
  /** Removes a server with all it holds; the bytes freed. */
  readonly remove: (id: string) => Promise<number>
  /** The bytes a server takes. */
  readonly size: (id: string) => Promise<number>
  /** The names of the keys given to a server's agents (never their values). */
  readonly keys: (id: string) => Promise<readonly string[]>
  /** Gives a key to a server's agents, or takes it away with an empty value. */
  readonly setKey: (id: string, name: string, value: string) => Promise<void>
}
