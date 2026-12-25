/**
 * What the app's shell says about the servers of this phone (the servers plugin's events and answers,
 * `src-tauri/plugins/servers/src/commands.rs`), read once at the edge into the contracts' shapes. Anything that does not read as one of these is dropped here, so the rest of the page takes
 * only whole values.
 */
import type { PhoneJob, PhoneServer, PhoneStep, PhoneVersions } from '@localix-code/contracts'
import { PHONE_PHASES, PHONE_STEP_STATES, PHONE_STEPS } from '@localix-code/contracts'
import { num, obj, oneOf, str } from '../read.ts'

const share = (value: number): number => Math.min(1, Math.max(0, value))

function stepOf(value: unknown): PhoneStep | null {
  const at = obj(value)
  const step = oneOf(PHONE_STEPS, at?.['step'])
  const state = oneOf(PHONE_STEP_STATES, at?.['state'])
  const label = str(at?.['label'])
  if (at === null || step === null || state === null || label === null) return null
  const done = num(at['done'])
  return {
    step,
    label,
    state,
    done: done === null ? null : share(done),
    detail: str(at['detail']),
    why: str(at['why']),
  }
}

function jobOf(value: unknown): PhoneJob | null {
  const at = obj(value)
  if (at === null || !Array.isArray(at['steps'])) return null
  return {
    steps: at['steps'].flatMap((step) => stepOf(step) ?? []),
    share: share(num(at['share']) ?? 0),
  }
}

function versionsOf(value: unknown): PhoneVersions {
  const at = obj(value)
  return {
    ubuntu: str(at?.['ubuntu']),
    node: str(at?.['node']),
    localixd: str(at?.['localixd']),
  }
}

export function serverOf(value: unknown): PhoneServer | null {
  const at = obj(value)
  const id = str(at?.['id'])
  const name = str(at?.['name'])
  const phase = oneOf(PHONE_PHASES, at?.['phase'])
  if (at === null || id === null || name === null || phase === null) return null
  return {
    id,
    name,
    phase,
    why: str(at['why']),
    job: jobOf(at['job']),
    installed: at['installed'] === true,
    versions: versionsOf(at['versions']),
  }
}

export const serversOf = (value: unknown): PhoneServer[] =>
  Array.isArray(value) ? value.flatMap((each) => serverOf(each) ?? []) : []

/** The web address a server asked to open; null for any other. */
export function openedOf(value: unknown): string | null {
  const url = str(obj(value)?.['url'])
  return url !== null && /^https?:\/\//.test(url) ? url : null
}

/** Where a running server is reached: its loopback port and this app's device token for it. */
export interface Endpoint {
  readonly port: number
  readonly token: string
}

export function endpointOf(value: unknown): Endpoint | null {
  const at = obj(value)
  const port = num(at?.['port'])
  const token = str(at?.['token'])
  return port === null || token === null || token === '' ? null : { port, token }
}
