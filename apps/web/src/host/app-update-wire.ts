/**
 * What the app's shell says about the app's own updates (`update://state` and the `update_*`
 * answers, one shape from every system: the update channel's `UpdateView`, told by the phone
 * plugin's `src/update/commands.rs` and the Mac's `src/platform/macos/update/commands.rs`), read
 * once at the edge into the ui's shape (`AppUpdateState`): the app's version and its update, how
 * one ready is finished, whether a phone's servers update on their own (none where it runs none),
 * the last look for the manifest and why it failed. Anything that does not read is dropped.
 */
import type { AppUpdate, AppUpdateState } from '@localix-code/ui'

import type { Obj } from './phone/wire.ts'
import { num, obj, oneOf, str } from './phone/wire.ts'

/** The event the shell tells the updates' state by. */
export const UPDATE_EVENT = 'update://state'

/** How each state reads, given the object and its `to`. */
const APP_STATES: Readonly<
  Record<AppUpdate['state'], (at: Obj, to: string | null) => AppUpdate | null>
> = {
  current: () => ({ state: 'current' }),
  available: (at, to) => {
    const size = num(at['size'])
    return to === null || size === null
      ? null
      : { state: 'available', to, size, urgent: at['urgent'] === true }
  },
  downloading: (at, to) =>
    to === null
      ? null
      : { state: 'downloading', to, done: Math.min(1, Math.max(0, num(at['done']) ?? 0)) },
  ready: (_, to) => (to === null ? null : { state: 'ready', to }),
  asked: (_, to) => (to === null ? null : { state: 'asked', to }),
  failed: (at, to) => {
    const why = str(at['why'])
    return why === null ? null : { state: 'failed', to, why }
  },
}

const STATE_NAMES = Object.keys(APP_STATES) as AppUpdate['state'][]

/** How an update that is ready is finished; a shell that says none has the system's installer. */
const FINISHES = ['installer', 'restart'] as const satisfies readonly AppUpdateState['finish'][]

function appOf(value: unknown): AppUpdate | null {
  const at = obj(value)
  const state = oneOf(STATE_NAMES, at?.['state'])
  return at === null || state === null ? null : APP_STATES[state](at, str(at['to']))
}

export function updateStateOf(value: unknown): AppUpdateState | null {
  const at = obj(value)
  const version = str(at?.['version'])
  const app = appOf(at?.['app'])
  if (at === null || version === null || app === null) return null
  const checked = num(at['checked'])
  return {
    version,
    app,
    auto: typeof at['auto'] === 'boolean' ? at['auto'] : null,
    checking: at['checking'] === true,
    checked: checked === null ? null : checked * 1000,
    error: str(at['error']),
    signed: at['signed'] === true,
    finish: oneOf(FINISHES, at['finish']) ?? 'installer',
  }
}
