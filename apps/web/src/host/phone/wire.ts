/**
 * What the app's shell says about the servers this phone runs for itself (the phone plugin's
 * `local://server` events and `local_*` answers, `src-tauri/plugins/phone/src/commands.rs`), read
 * once at the edge into the contracts' shapes: a server (its phase, its install's or update's
 * steps, what it holds and what is newer for it), the agents and keys a new one may take, an
 * address it asked to open, and the way into a running one. Anything that does not read as one of
 * these is dropped here, so the rest of the page takes only whole values.
 */
import type {
  PhoneAgent,
  PhoneCatalog,
  PhoneJob,
  PhoneOffer,
  PhoneOpened,
  PhoneServer,
  PhoneStep,
  PhoneVersions,
} from '@localix-code/contracts'
import {
  PHONE_AGENTS,
  PHONE_LAYERS,
  PHONE_PHASES,
  PHONE_STEP_STATES,
  PHONE_STEPS,
} from '@localix-code/contracts'

export type Obj = Readonly<Record<string, unknown>>

export const obj = (value: unknown): Obj | null =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Obj) : null

export const str = (value: unknown): string | null => (typeof value === 'string' ? value : null)

export const num = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null

export function oneOf<T extends string>(list: readonly T[], value: unknown): T | null {
  return list.find((each) => each === value) ?? null
}

function stepOf(value: unknown): PhoneStep | null {
  const at = obj(value)
  const step = oneOf(PHONE_STEPS, at?.['step'])
  const state = oneOf(PHONE_STEP_STATES, at?.['state'])
  const label = str(at?.['label'])
  if (at === null || step === null || state === null || label === null) return null
  const done = num(at['done'])
  return {
    step,
    agent: oneOf(PHONE_AGENTS, at['agent']),
    label,
    state,
    done: done === null ? null : Math.min(1, Math.max(0, done)),
    detail: str(at['detail']),
    why: str(at['why']),
  }
}

function jobOf(value: unknown): PhoneJob | null {
  const at = obj(value)
  if (at === null || !Array.isArray(at['steps'])) return null
  const steps = at['steps'].map(stepOf).filter((step): step is PhoneStep => step !== null)
  return { steps, share: Math.min(1, Math.max(0, num(at['share']) ?? 0)) }
}

function versionsOf(value: unknown): PhoneVersions {
  const at = obj(value)
  const agents: Partial<Record<PhoneAgent, string>> = {}
  const held = obj(at?.['agents'])
  for (const agent of PHONE_AGENTS) {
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

function offerOf(value: unknown): PhoneOffer {
  const at = obj(value)
  const layers = (Array.isArray(at?.['layers']) ? at['layers'] : []).flatMap((each) => {
    const layer = obj(each)
    const kind = oneOf(PHONE_LAYERS, layer?.['layer'])
    const to = str(layer?.['to'])
    const agent = oneOf(PHONE_AGENTS, layer?.['agent'])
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

export function serverOf(value: unknown): PhoneServer | null {
  const at = obj(value)
  const id = str(at?.['id'])
  const name = str(at?.['name'])
  const phase = oneOf(PHONE_PHASES, at?.['phase'])
  if (at === null || id === null || name === null || phase === null) return null
  const agents = Array.isArray(at['agents']) ? at['agents'] : []
  return {
    id,
    name,
    agents: agents
      .map((agent) => oneOf(PHONE_AGENTS, agent))
      .filter((a): a is PhoneAgent => a !== null),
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

export function serversOf(value: unknown): PhoneServer[] {
  return Array.isArray(value) ? value.map(serverOf).filter((s): s is PhoneServer => s !== null) : []
}

export function catalogOf(value: unknown): PhoneCatalog | null {
  const at = obj(value)
  const base = num(at?.['base'])
  if (at === null || base === null) return null
  const agents = (Array.isArray(at['agents']) ? at['agents'] : []).flatMap((each) => {
    const agent = obj(each)
    const id = oneOf(PHONE_AGENTS, agent?.['id'])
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

export function openedOf(value: unknown): PhoneOpened | null {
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
