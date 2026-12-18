/**
 * The page as a device of its account, as a pure machine (TERM-118, the plan's 3.3):
 * `loading → unenrolled → enrolling → verifying → member`, and out of `member` to `removed` when
 * the checked log no longer holds it, `conflict` when the relay's log cannot continue the kept
 * one (shorter, forked, another log), `invalid_log` when an entry does not hold, `offline` when
 * the relay cannot be reached. Every event carries the generation of the account it is for: a
 * change of account starts a new generation, and a late result of the old one changes nothing.
 * A conflict and a removal stay until a person acts: nothing resets trust or enrols again by
 * itself.
 */
import type { Reason } from '../trust/frames.ts'
import type { FailureKind } from './failure.ts'

/** How an enrolment ended: joined, ended by a reason of the protocol, or the log not holding
 *  the page after `done`, or the socket closed with no word. */
export type Enrolled = 'joined' | Reason | 'not_in_log' | 'closed'

/** What a log's check said. */
export type Checked =
  | { readonly as: 'member' }
  | { readonly as: 'not_member'; readonly wasMember: boolean }
  | { readonly as: 'empty' }
  | { readonly as: 'conflict'; readonly reason: string }
  | { readonly as: 'invalid' }
  /** The page's own store failed: not the network's fault, never retried by itself. */
  | { readonly as: 'storage' }
  /** The relay could not be asked: why, as `core/failure.ts` names it. */
  | { readonly as: 'unreachable'; readonly kind: FailureKind }

export type DeviceStage =
  | 'loading'
  | 'unenrolled'
  | 'enrolling'
  | 'verifying'
  | 'member'
  | 'removed'
  | 'conflict'
  | 'invalid_log'
  | 'offline'
  | 'storage_error'
  | 'no_machine'

export interface Device {
  readonly stage: DeviceStage
  readonly generation: number
  /** Why it stands where it does, for the person: the end of an enrolment, a conflict's reason. */
  readonly why: string | null
}

export type DeviceEvent =
  /** The page signed in to an account, or another one: a new generation. */
  | { readonly kind: 'account'; readonly generation: number }
  /** The kept device read (its keys made if it had none). */
  | { readonly kind: 'loaded'; readonly generation: number }
  | { readonly kind: 'checked'; readonly generation: number; readonly checked: Checked }
  /** The person asks to enrol this page. */
  | { readonly kind: 'enrol'; readonly generation: number }
  | { readonly kind: 'enrolled'; readonly generation: number; readonly ended: Enrolled }
  /** The person asks to check again (after a conflict, offline). */
  | { readonly kind: 'recheck'; readonly generation: number }

export type DeviceEffect =
  | { readonly kind: 'load'; readonly generation: number }
  | { readonly kind: 'check'; readonly generation: number }
  | { readonly kind: 'enroll'; readonly generation: number }
  /** Every stream of the old generation or of a device no longer trusted ends now. */
  | { readonly kind: 'stop_streams'; readonly generation: number }

export interface DeviceStep {
  readonly device: Device
  readonly effects: readonly DeviceEffect[]
}

export const START: Device = { stage: 'loading', generation: 0, why: null }

const to = (device: Device, stage: DeviceStage, why: string | null = null): Device => ({
  ...device,
  stage,
  why,
})
const stay = (device: Device): DeviceStep => ({ device, effects: [] })

/** Each check's verdict: where the device goes, and whether its streams must end. */
const VERDICT: {
  readonly [K in Checked['as']]: (
    device: Device,
    checked: Extract<Checked, { as: K }>,
  ) => DeviceStep
} = {
  member: (device) => stay(to(device, 'member')),
  not_member: (device, checked) =>
    checked.wasMember
      ? {
          device: to(device, 'removed'),
          effects: [{ kind: 'stop_streams', generation: device.generation }],
        }
      : stay(to(device, 'unenrolled')),
  empty: (device) => stay(to(device, 'no_machine')),
  conflict: (device, checked) => ({
    device: to(device, 'conflict', checked.reason),
    effects: [{ kind: 'stop_streams', generation: device.generation }],
  }),
  invalid: (device) => ({
    device: to(device, 'invalid_log'),
    effects: [{ kind: 'stop_streams', generation: device.generation }],
  }),
  storage: (device) => ({
    device: to(device, 'storage_error'),
    effects: [{ kind: 'stop_streams', generation: device.generation }],
  }),
  unreachable: (device, checked) => stay(to(device, 'offline', checked.kind)),
}

/** The stages a person may ask to enrol from, and to check again from. */
const ENROLS_FROM: ReadonlySet<DeviceStage> = new Set(['unenrolled', 'removed'])
const RECHECKS_FROM: ReadonlySet<DeviceStage> = new Set([
  'conflict',
  'offline',
  'invalid_log',
  'storage_error',
  'no_machine',
])
/** The stages a load's, a check's and an enrolment's result is waited in. */
const LOADING: ReadonlySet<DeviceStage> = new Set(['loading'])
const CHECKING: ReadonlySet<DeviceStage> = new Set(['verifying'])
const ENROLLING: ReadonlySet<DeviceStage> = new Set(['enrolling'])

/** Whether an event is for the generation it names: all but a change of account, which makes one. */
const OF_GENERATION: Readonly<Record<DeviceEvent['kind'], boolean>> = {
  account: false,
  loaded: true,
  checked: true,
  enrol: true,
  enrolled: true,
  recheck: true,
}

type On = {
  readonly [K in DeviceEvent['kind']]: (
    device: Device,
    event: Extract<DeviceEvent, { kind: K }>,
  ) => DeviceStep
}

const ON: On = {
  account: (device, { generation }) =>
    generation <= device.generation
      ? stay(device)
      : {
          device: { stage: 'loading', generation, why: null },
          effects: [
            { kind: 'stop_streams', generation: device.generation },
            { kind: 'load', generation },
          ],
        },
  loaded: (device) =>
    LOADING.has(device.stage)
      ? {
          device: to(device, 'verifying'),
          effects: [{ kind: 'check', generation: device.generation }],
        }
      : stay(device),
  checked: (device, { checked }) => {
    const canFailLoad = LOADING.has(device.stage) && checked.as === 'storage'
    if (!CHECKING.has(device.stage) && !canFailLoad) return stay(device)
    const verdict = VERDICT[checked.as] as (device: Device, checked: Checked) => DeviceStep
    return verdict(device, checked)
  },
  enrol: (device) =>
    ENROLS_FROM.has(device.stage)
      ? {
          device: to(device, 'enrolling'),
          effects: [{ kind: 'enroll', generation: device.generation }],
        }
      : stay(device),
  enrolled: (device, { ended }) => {
    if (!ENROLLING.has(device.stage)) return stay(device)
    // Joined or not, only the checked log says what the page is.
    const why = ended === 'joined' ? null : ended
    return {
      device: to(device, 'verifying', why),
      effects: [{ kind: 'check', generation: device.generation }],
    }
  },
  recheck: (device) =>
    RECHECKS_FROM.has(device.stage)
      ? {
          device: to(device, 'verifying', device.why),
          effects: [{ kind: 'check', generation: device.generation }],
        }
      : stay(device),
}

export function stepDevice(device: Device, event: DeviceEvent): DeviceStep {
  // A result of another account's generation is late: it changes nothing.
  if (OF_GENERATION[event.kind] && event.generation !== device.generation) return stay(device)
  const on = ON[event.kind] as (device: Device, event: DeviceEvent) => DeviceStep
  return on(device, event)
}
