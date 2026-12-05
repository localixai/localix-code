/**
 * What the app's own shell says about its updates (`src-tauri/src/update`), read once at the
 * edge: the app's version and its update (current, available, downloading, ready, handed to
 * Android's installer, failed), whether servers update on their own, the last look for the
 * manifest and why it failed. A server's versions and what is newer for it come with the server
 * (`local-wire.ts`). Anything that does not read is dropped here.
 *
 * The commands, each answered at once while the work goes on and is told by `update://state`
 * (the app) or `local://server` (a server):
 * - `update_state` → UpdateState: also the app's start, so the shell looks when that is due
 *   (at most once every six hours; again each time the app comes back to the front);
 * - `update_check` → UpdateState: looks now;
 * - `update_app` → UpdateState: downloads the app's update, then Android's installer asks the
 *   person;
 * - `update_server { id, layer }` → a server: `layer` is an UpdateLayer;
 * - `update_set_auto { on }` → UpdateState;
 * - `local_kept_size` → bytes kept for every server (the prepared system, the npm cache).
 */

import type { AgentKey } from './local-wire.ts'
import { AGENTS, num, obj, oneOf, str } from './local-wire.ts'

type Obj = NonNullable<ReturnType<typeof obj>>

/** The event the shell tells the update's state by. */
export const UPDATE_EVENT = 'update://state'

/** The app's own update. */
type AppUpdate =
  | { readonly state: 'current' }
  | {
      readonly state: 'available'
      readonly to: string
      readonly size: number
      /** This app is below the lowest safe version. */
      readonly urgent: boolean
    }
  | { readonly state: 'downloading'; readonly to: string; readonly done: number }
  | { readonly state: 'ready'; readonly to: string }
  /** Android's installer shows its prompt: the person confirms there. */
  | { readonly state: 'asked'; readonly to: string }
  | { readonly state: 'failed'; readonly to: string | null; readonly why: string }

/** Where updates stand. */
export interface UpdateState {
  /** The app's own version. */
  readonly version: string
  readonly app: AppUpdate
  /** Servers bring updates in on their own when idle. */
  readonly auto: boolean
  readonly checking: boolean
  /** When the manifest was last read, in milliseconds since the epoch. */
  readonly checked: number | null
  /** Why the last look failed. */
  readonly error: string | null
  /** This build has a release key; without one it takes no update. */
  readonly signed: boolean
}

/** What a server's update brings in: everything, the system (packages and Node.js), localixd or
 * one agent. */
export type UpdateLayer = 'all' | 'system' | 'localixd' | AgentKey

export const UPDATE_LAYERS: readonly UpdateLayer[] = ['all', 'system', 'localixd', ...AGENTS]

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

function appOf(value: unknown): AppUpdate | null {
  const at = obj(value)
  const state = oneOf(STATE_NAMES, at?.['state'])
  return at === null || state === null ? null : APP_STATES[state](at, str(at['to']))
}

export function updateStateOf(value: unknown): UpdateState | null {
  const at = obj(value)
  const version = str(at?.['version'])
  const app = appOf(at?.['app'])
  if (at === null || version === null || app === null) return null
  const checked = num(at['checked'])
  return {
    version,
    app,
    auto: at['auto'] !== false,
    checking: at['checking'] === true,
    checked: checked === null ? null : checked * 1000,
    error: str(at['error']),
    signed: at['signed'] === true,
  }
}

export function updateLayerOf(value: unknown): UpdateLayer | null {
  return oneOf(UPDATE_LAYERS, value)
}
