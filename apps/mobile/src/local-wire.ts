/**
 * What the app's own shell says about the servers this phone runs for itself (`src-tauri/src/
 * local`), read once at the edge: a server (its phase, its install's or update's steps, what it
 * holds and what is newer for it), the agents it may hold, a sign-in's output, an address it asked
 * to open. Anything that does not read as one of
 * these is dropped here, so the rest of the page takes only whole values.
 */

const PHASES = ['stopped', 'installing', 'starting', 'running', 'stopping', 'failed'] as const
/** Where a server is. */
export type Phase = (typeof PHASES)[number]

export const AGENTS = ['claude', 'codex', 'llx'] as const
/** An agent a server may hold. */
export type AgentKey = (typeof AGENTS)[number]

const STEPS = [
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
type StepKind = (typeof STEPS)[number]

const STEP_STATES = ['waiting', 'running', 'done', 'failed'] as const
export type StepState = (typeof STEP_STATES)[number]

/** One step of an install. */
export interface Step {
  readonly step: StepKind
  readonly agent: AgentKey | null
  readonly label: string
  readonly state: StepState
  /** Its share done, 0 to 1, when known. */
  readonly done: number | null
  /** What it does now. */
  readonly detail: string | null
  /** Why it failed. */
  readonly why: string | null
}

/** An install's steps and the share of the whole done. */
export interface Job {
  readonly steps: readonly Step[]
  readonly share: number
}

/** What a server holds (its `versions.json`); a version it does not know is null. */
interface Versions {
  readonly ubuntu: string | null
  readonly node: string | null
  readonly localixd: string | null
  /** The revision of the system's packages. */
  readonly system: string | null
  readonly agents: Readonly<Partial<Record<AgentKey, string>>>
  /** The last localixd tried and taken back, and why. */
  readonly refused: { readonly version: string; readonly why: string } | null
}

const LAYERS = ['system', 'node', 'localixd', 'agent'] as const
/** A layer of a server an update brings in. */
type Layer = (typeof LAYERS)[number]

/** One layer with a newer version. */
interface Available {
  readonly layer: Layer
  readonly agent: AgentKey | null
  readonly from: string | null
  readonly to: string
  /** What the server holds is below the lowest safe version. */
  readonly urgent: boolean
  /** This localixd was tried on the server and taken back; only a tap tries it again. */
  readonly refused: boolean
}

/** What is newer for a server. */
interface Offer {
  readonly layers: readonly Available[]
  readonly urgent: boolean
}

/** A server on this phone. */
export interface LocalServer {
  readonly id: string
  readonly name: string
  readonly agents: readonly AgentKey[]
  readonly port: number | null
  readonly phase: Phase
  readonly why: string | null
  readonly job: Job | null
  /** Whether its system, localixd and its access are in place. */
  readonly installed: boolean
  readonly versions: Versions
  readonly offer: Offer
  /** An update waits for the server to be idle (no turn in flight). */
  readonly waiting: boolean
}

/** An agent's sign-in on a server. */
export interface SignIn {
  readonly id: string
  readonly lines: readonly string[]
  /** Null while it runs; then whether it succeeded. */
  readonly ended: boolean | null
}

/** What a new server downloads, the agents and the keys offered. */
export interface Catalog {
  readonly base: number
  /** The prepared system is on the phone: a new server copies it and downloads none of `base`. */
  readonly ready: boolean
  readonly agents: readonly {
    readonly id: AgentKey
    readonly label: string
    readonly megabytes: number
  }[]
  readonly keys: readonly { readonly name: string; readonly label: string }[]
}

/** An address a server asked the phone's browser to open. */
export interface Opened {
  readonly id: string
  readonly url: string
}

type Obj = Readonly<Record<string, unknown>>

export const obj = (value: unknown): Obj | null =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Obj) : null

export const str = (value: unknown): string | null => (typeof value === 'string' ? value : null)

export const num = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null

export function oneOf<T extends string>(list: readonly T[], value: unknown): T | null {
  return list.find((each) => each === value) ?? null
}

function stepOf(value: unknown): Step | null {
  const at = obj(value)
  const step = oneOf(STEPS, at?.['step'])
  const state = oneOf(STEP_STATES, at?.['state'])
  const label = str(at?.['label'])
  if (at === null || step === null || state === null || label === null) return null
  const done = num(at['done'])
  return {
    step,
    agent: oneOf(AGENTS, at['agent']),
    label,
    state,
    done: done === null ? null : Math.min(1, Math.max(0, done)),
    detail: str(at['detail']),
    why: str(at['why']),
  }
}

function jobOf(value: unknown): Job | null {
  const at = obj(value)
  if (at === null || !Array.isArray(at['steps'])) return null
  const steps = at['steps'].map(stepOf).filter((step): step is Step => step !== null)
  return { steps, share: Math.min(1, Math.max(0, num(at['share']) ?? 0)) }
}

function versionsOf(value: unknown): Versions {
  const at = obj(value)
  const agents: Partial<Record<AgentKey, string>> = {}
  const held = obj(at?.['agents'])
  for (const agent of AGENTS) {
    const version = str(held?.[agent])
    if (version !== null) agents[agent] = version
  }
  const refused = obj(at?.['refused'])
  const version = str(refused?.['version'])
  const why = str(refused?.['why'])
  return {
    ubuntu: str(at?.['ubuntu']),
    node: str(at?.['node']),
    localixd: str(at?.['localixd']),
    system: str(at?.['system']),
    agents,
    refused: version === null || why === null ? null : { version, why },
  }
}

function offerOf(value: unknown): Offer {
  const at = obj(value)
  const layers = (Array.isArray(at?.['layers']) ? at['layers'] : []).flatMap((each) => {
    const layer = obj(each)
    const kind = oneOf(LAYERS, layer?.['layer'])
    const to = str(layer?.['to'])
    const agent = oneOf(AGENTS, layer?.['agent'])
    if (kind === null || to === null || (kind === 'agent' && agent === null)) return []
    return [
      {
        layer: kind,
        agent,
        from: str(layer?.['from']),
        to,
        urgent: layer?.['urgent'] === true,
        refused: layer?.['refused'] === true,
      },
    ]
  })
  return { layers, urgent: layers.some((layer) => layer.urgent) }
}

export function serverOf(value: unknown): LocalServer | null {
  const at = obj(value)
  const id = str(at?.['id'])
  const name = str(at?.['name'])
  const phase = oneOf(PHASES, at?.['phase'])
  if (at === null || id === null || name === null || phase === null) return null
  const agents = Array.isArray(at['agents']) ? at['agents'] : []
  return {
    id,
    name,
    agents: agents.map((agent) => oneOf(AGENTS, agent)).filter((a): a is AgentKey => a !== null),
    port: num(at['port']),
    phase,
    why: str(at['why']),
    job: jobOf(at['job']),
    installed: at['installed'] === true,
    versions: versionsOf(at['versions']),
    offer: offerOf(at['offer']),
    waiting: at['waiting'] === true,
  }
}

export function serversOf(value: unknown): LocalServer[] {
  return Array.isArray(value) ? value.map(serverOf).filter((s): s is LocalServer => s !== null) : []
}

export function signInOf(value: unknown): SignIn | null {
  const at = obj(value)
  const id = str(at?.['id'])
  if (at === null || id === null || !Array.isArray(at['lines'])) return null
  const ended = at['ended']
  return {
    id,
    lines: at['lines'].filter((line): line is string => typeof line === 'string'),
    ended: typeof ended === 'boolean' ? ended : null,
  }
}

export function catalogOf(value: unknown): Catalog | null {
  const at = obj(value)
  const base = num(at?.['base'])
  if (at === null || base === null) return null
  const agents = (Array.isArray(at['agents']) ? at['agents'] : []).flatMap((each) => {
    const agent = obj(each)
    const id = oneOf(AGENTS, agent?.['id'])
    const label = str(agent?.['label'])
    return id === null || label === null
      ? []
      : [{ id, label, megabytes: num(agent?.['megabytes']) ?? 0 }]
  })
  const keys = (Array.isArray(at['keys']) ? at['keys'] : []).flatMap((each) => {
    const pair = Array.isArray(each) ? each : []
    const name = str(pair[0])
    const label = str(pair[1])
    return name === null || label === null ? [] : [{ name, label }]
  })
  return { base, ready: at['ready'] === true, agents, keys }
}

export function openedOf(value: unknown): Opened | null {
  const at = obj(value)
  const id = str(at?.['id'])
  const url = str(at?.['url'])
  const web = url !== null && /^https?:\/\//.test(url)
  return id === null || url === null || !web ? null : { id, url }
}

export function endpointOf(value: unknown): { port: number; token: string } | null {
  const at = obj(value)
  const port = num(at?.['port'])
  const token = str(at?.['token'])
  return port === null || token === null || token === '' ? null : { port, token }
}
