/**
 * The app's own update over the composer, where the person looks: one that waits for them, with the one press that finishes it
 * (a restart into it, the system's installer), and one that did not go, with why and another try. What goes on by itself, a
 * look or a download, is the Event Center's and Settings' (`home/app-updates.ts`). × puts it off in every chat until the app starts
 * again or a newer one comes; one that mends what is not safe cannot be put off.
 */
import { useSyncExternalStore } from 'react'

import type { AppUpdate, AppUpdates, AppUpdateState } from '../home/app-updates.ts'
import { updateAction } from '../home/app-updates.ts'
import { useSlots } from '../slots.tsx'
import type { Alert } from './alert.ts'

const NO_UPDATES: Pick<AppUpdates, 'subscribe' | 'snapshot'> = {
  subscribe: () => () => undefined,
  snapshot: () => null,
}

/** The updates put off, for every chat of this page. */
let later: ReadonlySet<string> = new Set()
const watchers = new Set<() => void>()
const follow = (watcher: () => void) => {
  watchers.add(watcher)
  return () => void watchers.delete(watcher)
}
function putOff(key: string): void {
  later = new Set([...later, key])
  for (const watcher of watchers) watcher()
}

type Said = Pick<Alert, 'tone' | 'icon' | 'text' | 'aside'> & {
  readonly label: string
  /** It cannot be put off. */
  readonly stays?: boolean
}

const APP = 'Localix Code'

const said = (
  tone: 'offer' | 'warning',
  text: string,
  aside: string | null,
  label: string,
): Said => ({
  tone,
  icon: tone === 'offer' ? 'download' : 'warn',
  text,
  aside,
  label,
})

type Says = {
  readonly [S in AppUpdate['state']]: (
    app: Extract<AppUpdate, { state: S }>,
    state: AppUpdateState,
  ) => Said | null
}

const SAYS: Says = {
  current: () => null,
  available: ({ to, urgent }) => ({
    ...said('offer', `${APP} ${to} is out`, urgent ? 'an important fix' : null, 'Update'),
    stays: urgent,
  }),
  downloading: () => null,
  ready: ({ to }, { finish }) =>
    said(
      'offer',
      `${APP} ${to} is ready`,
      finish === 'restart' ? 'it restarts, your agents go on' : null,
      'Update',
    ),
  // The system's own question stands before them.
  asked: () => null,
  failed: ({ to, why }) =>
    to === null ? null : said('warning', `${APP} did not update to ${to}`, why, 'Try Again'),
}

/** What the composer says of the update now; null, nothing. */
export function updateAlert(
  state: AppUpdateState | null,
  act: () => void,
  hide: (key: string) => void,
  hidden: ReadonlySet<string>,
): Alert | null {
  if (state === null || updateAction(state) === null) return null
  const { app } = state
  const says = (SAYS[app.state] as (app: AppUpdate, state: AppUpdateState) => Said | null)(
    app,
    state,
  )
  if (says === null) return null
  const key = `${app.state} ${'to' in app ? app.to : ''}`
  if (hidden.has(key)) return null
  const { label, stays = false, ...words } = says
  return {
    ...words,
    action: { label, run: act },
    hide: stays ? null : () => hide(key),
  }
}

/** None in the small window over another app, which is for what the person does there. */
export function useUpdateAlert(): Alert | null {
  const { app, small } = useSlots()
  const updates = app?.updates ?? null
  const { subscribe, snapshot } = updates ?? NO_UPDATES
  const state = useSyncExternalStore(subscribe, snapshot, () => null)
  const hidden = useSyncExternalStore(
    follow,
    () => later,
    () => later,
  )
  if (updates === null || small !== undefined) return null
  return updateAlert(state, () => void updates.updateApp(), putOff, hidden)
}
