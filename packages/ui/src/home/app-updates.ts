/**
 * The app's own updates where its shell takes them (the phone's app and the Mac's, TERM-120): the
 * app's version and its update (current, available, downloading, ready, handed to the system's
 * installer, failed), how one that is ready is finished (the system's installer on a phone, a
 * restart on a computer, the store's own where the app came from one), the last look and why it failed. The host reads it from its shell and acts through `AppUpdates`; a host that takes
 * no updates gives none, and nothing of it shows. Settings' words for each state are here. Pure.
 */

/** The app's own update. */
export type AppUpdate =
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
  /** The system's installer shows its prompt: the person confirms there. */
  | { readonly state: 'asked'; readonly to: string }
  | { readonly state: 'failed'; readonly to: string | null; readonly why: string }

/** Where updates stand. */
export interface AppUpdateState {
  /** The app's own version. */
  readonly version: string
  readonly app: AppUpdate
  readonly checking: boolean
  /** When the manifest was last read, in milliseconds since the epoch. */
  readonly checked: number | null
  /** Why the last look failed. */
  readonly error: string | null
  /** This build has a release key; without one it takes no update. */
  readonly signed: boolean
  /** How an update that is ready is finished: the system's installer, a restart into it, or the
   *  store the app came from, which brings it in itself. */
  readonly finish: 'installer' | 'restart' | 'store'
}

/** The app's updates, through the host's shell. */
export interface AppUpdates {
  readonly subscribe: (heard: () => void) => () => void
  /** Null until the shell first answers. */
  readonly snapshot: () => AppUpdateState | null
  /** Looks for updates now. */
  readonly check: () => Promise<void>
  /** Downloads the app's update; once it is ready, the system's installer asks the person, or
   *  the app restarts as it. */
  readonly updateApp: () => Promise<void>
}

/** A size as a person reads it: whole megabytes, never none. */
export const megabytes = (bytes: number): string => `${Math.max(1, Math.round(bytes / 1e6))} MB`

/** "just now", "12 min ago", "3 h ago", "2 days ago". */
export function ago(at: number, now: number): string {
  const minutes = Math.floor((now - at) / 60_000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.floor(minutes / 60)
  return hours < 48 ? `${hours} h ago` : `${Math.floor(hours / 24)} days ago`
}

const LOOK_FAILED = 'Couldn’t check for updates. Check again later.'

/**
 * What the row says while the app is current: the last look, or that it failed, in words a
 * person can act on; the system's own reason (an address, an io error) means nothing to them.
 */
function lookSaid(state: AppUpdateState, now: number): string {
  if (state.checking) return 'Checking for updates…'
  if (state.error !== null) return LOOK_FAILED
  return state.checked === null ? 'Up to date' : `Up to date · checked ${ago(state.checked, now)}`
}

type Said = {
  readonly [S in AppUpdate['state']]: (
    app: Extract<AppUpdate, { state: S }>,
    state: AppUpdateState,
    now: number,
  ) => string
}

const SAID: Said = {
  current: (_, state, now) => lookSaid(state, now),
  available: (app) =>
    `${app.urgent ? 'Important fix · ' : ''}${app.to} is out · ${megabytes(app.size)}`,
  downloading: (app) => `Downloading ${app.to} · ${Math.round(app.done * 100)}%`,
  ready: (app, state) =>
    state.finish === 'restart'
      ? `${app.to} is ready · restart to install it`
      : `${app.to} is downloaded`,
  asked: (app) => `Android asks you to install ${app.to}`,
  failed: (app) => (app.to === null ? LOOK_FAILED : `Couldn’t update to ${app.to}: ${app.why}`),
}

/** The app's update in words, for the line under its version. */
export function updateSaid(state: AppUpdateState, now: number): string {
  if (!state.signed) return 'This build takes no updates'
  if (state.finish === 'store') return 'Google Play keeps the app up to date'
  const said = SAID[state.app.state] as (app: AppUpdate, s: AppUpdateState, n: number) => string
  return said(state.app, state, now)
}

type Action = 'Check' | 'Update' | 'Install' | 'Restart' | 'Retry'

type Actions = {
  readonly [S in AppUpdate['state']]: (
    app: Extract<AppUpdate, { state: S }>,
    state: AppUpdateState,
  ) => Action | null
}

/** The one action the row offers in each state; none while work goes on. A failed download is
 *  tried again; a failed look is looked again. */
const ACTIONS: Actions = {
  current: (_, state) => (state.checking ? null : 'Check'),
  available: () => 'Update',
  downloading: () => null,
  ready: (_, state) => (state.finish === 'restart' ? 'Restart' : 'Install'),
  asked: () => 'Install',
  failed: (app) => (app.to === null ? 'Check' : 'Retry'),
}

/** The one action the row offers, by its words; none in a build that takes no updates, or whose
 *  store brings them. */
export function updateAction(state: AppUpdateState): Action | null {
  if (!state.signed || state.finish === 'store') return null
  const act = ACTIONS[state.app.state] as (app: AppUpdate, s: AppUpdateState) => Action | null
  return act(state.app, state)
}
