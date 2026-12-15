/**
 * Another computer joining the account, as the window hears it (TERM-123): the window never sees
 * the install on the other computer, only what follows it. Without a key the new localixd asks
 * to join and shows a code (`requests`), let in here by its code; with one it joins at once. It is
 * in the account once the trust log lists it (`devices`, told by `trust/changed`), and online once
 * the account's machines list it (the relay's list, read again when it joined). A device the
 * window already had, this machine, and a browser (a device of another kind, let in by its own
 * dialog) are never taken for it. Pure: what is heard comes in.
 */
import type {
  AccountDeviceView,
  JoinRequestView,
  LocalixAccountView,
} from '@localix-code/contracts'

import type { FlowStep, FlowStepState } from '../controls/step-flow.tsx'
import type { MachineEntry } from './machine-list.ts'

export interface JoinSeen {
  /** The new computer, once the trust log lists it. */
  readonly device: AccountDeviceView | null
  /** Its request to join, while it asks with a code. */
  readonly request: JoinRequestView | null
  /** Whether the account's machines list it on its link. */
  readonly online: boolean
}

/** A browser is let in by its own dialog: never the computer this flow waits for. */
const computer = (thing: { readonly platform: string }) => thing.platform !== 'browser'

/** What the window has heard of the new computer, against the devices it had as it opened. */
export function joinSeen(
  account: LocalixAccountView,
  before: ReadonlySet<string>,
  list: readonly MachineEntry[],
): JoinSeen {
  const device =
    account.devices.find((one) => !one.here && !before.has(one.id) && computer(one)) ?? null
  const request = device === null ? (account.requests.find(computer) ?? null) : null
  const online = device !== null && list.some((machine) => machine.id === device.id)
  return { device, request, online }
}

const step = (label: string, state: FlowStepState, detail?: string): FlowStep => ({
  id: label,
  label,
  state,
  ...(detail === undefined ? {} : { detail }),
})

/** The joining step: let in by its code while it asks, done once listed. */
function joining(seen: JoinSeen): FlowStep {
  const { request } = seen
  if (seen.device !== null) return step('Join your account', 'passed')
  if (request === null) return step('Join your account', 'queued')
  return step(
    'Join your account',
    'running',
    request.ready
      ? `Type the code ${request.name} shows.`
      : `Waiting for ${request.name} to show its code…`,
  )
}

/**
 * The steps as heard: localixd installed (it can only ask or join after), in the account, and,
 * where the window lists the account's machines (`listed`), online.
 */
export function joinSteps(seen: JoinSeen, listed: boolean): readonly FlowStep[] {
  const begun = seen.device !== null || seen.request !== null
  const steps = [step('Install localixd', begun ? 'passed' : 'queued'), joining(seen)]
  if (!listed) return steps
  const online = seen.online
    ? step('Come online', 'passed')
    : seen.device === null
      ? step('Come online', 'queued')
      : step('Come online', 'running', 'Through your account’s relay')
  return [...steps, online]
}

/** A device's system, in its own name. */
const SYSTEMS: Readonly<Record<string, string>> = {
  macos: 'macOS',
  linux: 'Linux',
  windows: 'Windows',
  ios: 'iOS',
  android: 'Android',
}

export const systemOf = (platform: string): string => SYSTEMS[platform] ?? platform
