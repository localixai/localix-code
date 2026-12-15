/**
 * The app's own update as the Event Center says it, as a computer's app says it of itself: one
 * being fetched is work going on, one ready waits for a restart (its row restarts into it), and
 * one that failed, or a look whose manifest was refused, says why. Read from where the app's
 * updates stand (`AppUpdateState`), which the host keeps; nothing is kept here. Pure.
 */
import type { AppUpdate, AppUpdateState } from '../home/app-updates.ts'
import type { WindowEvent } from './event-kinds.ts'

const settings = { to: 'settings' } as const
const ABOUT = 'Localix Code'

type Says = {
  readonly [S in AppUpdate['state']]: (
    app: Extract<AppUpdate, { state: S }>,
    state: AppUpdateState,
  ) => WindowEvent | null
}

/** A look that failed: why, under the words Settings' row says it in. */
const looked = (state: AppUpdateState): WindowEvent | null =>
  state.error === null
    ? null
    : {
        key: `unupdated:look:${state.error}`,
        kind: 'unupdated',
        title: 'Couldn’t check for updates',
        detail: state.error,
        lead: settings,
      }

const SAYS: Says = {
  current: (_, state) => looked(state),
  // A newer app is fetched at once where a restart finishes it; until then, nothing to say.
  available: () => null,
  downloading: (app) => ({
    key: `working:update:${app.to}`,
    kind: 'working',
    title: `Updating ${ABOUT} to ${app.to}`,
    detail: `${Math.round(app.done * 100)}%`,
    lead: settings,
  }),
  ready: (app, state) =>
    state.finish === 'restart'
      ? {
          key: `update:${app.to}`,
          kind: 'update',
          title: `${ABOUT} ${app.to} is ready`,
          detail: `You have ${state.version}. Restart to install it.`,
          lead: { to: 'restart' },
        }
      : null,
  asked: () => null,
  failed: (app, state) =>
    app.to === null
      ? looked(state)
      : {
          key: `unupdated:app:${app.why}`,
          kind: 'unupdated',
          title: `${ABOUT} did not update`,
          detail: app.why,
          lead: settings,
        },
}

/** The events of the app's own update; none where the host takes no updates or has a build
 *  that takes none. */
export function updateEvents(state: AppUpdateState | null): WindowEvent[] {
  if (state === null || !state.signed) return []
  const says = SAYS[state.app.state] as (app: AppUpdate, s: AppUpdateState) => WindowEvent | null
  const event = says(state.app, state)
  return event === null ? [] : [event]
}
