/**
 * A phone and its server, as the app's shell would tell the page: a setup by the phone's own
 * plan (`apps/web/src-tauri/plugins/servers/src/plan.rs`), each step's share and what it
 * does now, a stop with why, and the server running, stopped or failed. The catalogue's frames of
 * the server's screens are told these.
 */
import { offeredAgents } from '@localix-code/contracts'
import type { PhoneJob, PhoneServer, PhoneServers, PhoneStep } from '@localix-code/contracts'

type Planned = readonly [PhoneStep['step'], string, string | null]

/** The plan's steps, and what each says while it runs. */
const PLAN: readonly Planned[] = [
  ['system', 'Linux', 'Unpacking'],
  ['localixd', 'Localix engine', null],
  ['setup', 'Private access', 'Making this app’s access'],
  ['cli', 'Localix CLI', null],
  ['start', 'Start', 'Starting localixd'],
]

const NO_ROOM = 'There is no room left on this phone.'

function jobAt(at: number, stopped: boolean): PhoneJob {
  const steps = PLAN.map(([step, label, doing], index): PhoneStep => {
    const now = index === at
    const under = stopped ? 'failed' : 'running'
    return {
      step,
      label,
      state: index < at ? 'done' : now ? under : 'waiting',
      done: now && step === 'system' ? 0.42 : null,
      detail: now && !stopped ? doing : null,
      why: now && stopped ? NO_ROOM : null,
    }
  })
  return { steps, share: at / PLAN.length }
}

const HELD = {
  ubuntu: '24.04.5',
  node: '26.15.1',
  localixd: '0.19.0',
}

const READY: PhoneServer = {
  id: 'a1b2c3',
  name: 'This phone',
  phase: 'running',
  why: null,
  job: null,
  installed: true,
  versions: HELD,
}

const settingUp = (at: number, stopped: boolean): PhoneServer => ({
  ...READY,
  phase: stopped ? 'failed' : 'installing',
  why: stopped ? NO_ROOM : null,
  job: jobAt(at, stopped),
  installed: false,
})

/** A server at each moment a screen of it is drawn in. */
export const PHONE_MOMENTS = {
  unpacking: settingUp(0, false),
  'no-room': settingUp(0, true),
  ready: { ...READY, job: jobAt(PLAN.length, false) },
  running: READY,
  stopped: { ...READY, phase: 'stopped' },
  failed: { ...READY, phase: 'failed', why: 'localixd ended: out of memory' },
} as const satisfies Record<string, PhoneServer>
export type PhoneMoment = keyof typeof PHONE_MOMENTS

/** What a new server offers, the very agents the app carries the words and marks of. */
export const PHONE_OFFERED = offeredAgents()

const done = () => Promise.resolve()

/** The phone's servers with `server` alone on it; every act is taken and changes nothing. */
export const phoneServersOf = (server: PhoneServer): PhoneServers => {
  const all = [server]
  return {
    subscribe: () => () => undefined,
    snapshot: () => all,
    create: () => Promise.resolve(server),
    start: done,
    stop: done,
    repair: done,
    remote: done,
    rename: done,
    remove: () => Promise.resolve(1_240_000_000),
    size: () => Promise.resolve(1_240_000_000),
  }
}
