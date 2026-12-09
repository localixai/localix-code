/**
 * Settings' Updates: the app's version and its update, one row with the one action that fits
 * (Check, Update, Install, Retry) and the download's bar, and the switch that lets the phone's
 * servers update on their own when idle. An update below the lowest safe version says so first.
 * A build with no release key says it takes no update and offers nothing.
 */
import { Download, RefreshCw, Server } from 'lucide-react'
import { useSyncExternalStore } from 'react'

import type { RowAction } from './settings-parts.tsx'
import { ActionRow, Section, SwitchRow } from './settings-parts.tsx'
import type { Updates } from './update.ts'
import type { UpdateState } from './update-wire.ts'

type App = UpdateState['app']

const megabytes = (bytes: number): string => `${Math.max(1, Math.round(bytes / 1e6))} MB`

/** "just now", "12 min ago", "3 h ago", "2 days ago". */
function ago(at: number, now: number): string {
  const minutes = Math.floor((now - at) / 60_000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.floor(minutes / 60)
  return hours < 48 ? `${hours} h ago` : `${Math.floor(hours / 24)} days ago`
}

/**
 * What the row says while the app is current: the last look, or that it failed, in words a
 * person can act on; the system's own reason (an address, an io error) means nothing to them.
 */
function lookSaid(state: UpdateState): string {
  if (state.checking) return 'Checking for updates'
  if (state.error !== null) return 'Couldn’t check for updates. Check again later.'
  return state.checked === null
    ? 'Up to date'
    : `Up to date · checked ${ago(state.checked, Date.now())}`
}

/** What the row says in each state of the app's update. */
const SAID: {
  readonly [S in App['state']]: (app: Extract<App, { state: S }>, state: UpdateState) => string
} = {
  current: (_, state) => lookSaid(state),
  available: (app) =>
    `${app.urgent ? 'Important fix · ' : ''}${app.to} is out · ${megabytes(app.size)}`,
  downloading: (app) => `Downloading ${app.to} · ${Math.round(app.done * 100)}%`,
  ready: (app) => `${app.to} is downloaded`,
  asked: (app) => `Android asks you to install ${app.to}`,
  failed: (app) =>
    app.to === null
      ? 'Couldn’t check for updates. Check again later.'
      : `Couldn’t download ${app.to}`,
}

function said(app: App, state: UpdateState): string {
  return (SAID[app.state] as (app: App, state: UpdateState) => string)(app, state)
}

/** The row's glyph: a look while current, a download otherwise. */
const ICON: { readonly [S in App['state']]: typeof Download } = {
  current: RefreshCw,
  available: Download,
  downloading: Download,
  ready: Download,
  asked: Download,
  failed: RefreshCw,
}

function AppRow({ updates, state }: { readonly updates: Updates; readonly state: UpdateState }) {
  const { app } = state
  const check: RowAction = { label: 'Check', run: () => void updates.check() }
  const update: RowAction = { label: 'Update', run: () => void updates.updateApp() }
  const install: RowAction = { label: 'Install', run: () => void updates.updateApp() }
  const actions: { readonly [S in App['state']]: RowAction | null } = {
    current: state.checking ? null : check,
    available: update,
    downloading: null,
    ready: install,
    asked: install,
    // A failed download is tried again; a failed look is looked again.
    failed: 'why' in app && app.to !== null ? { ...update, label: 'Retry' } : check,
  }
  return (
    <ActionRow
      icon={ICON[app.state]}
      label={`Localix Code ${state.version}`}
      detail={state.signed ? said(app, state) : 'This build takes no updates'}
      action={state.signed ? actions[app.state] : null}
      share={'done' in app ? app.done : null}
      busy={'done' in app || state.checking}
    />
  )
}

export function UpdatesSection({ updates }: { readonly updates: Updates }) {
  const state = useSyncExternalStore(updates.subscribe, updates.snapshot)
  if (state === null) return null
  return (
    <Section title="Updates">
      <AppRow updates={updates} state={state} />
      <SwitchRow
        icon={Server}
        label="Update servers automatically"
        detail={state.auto ? 'When a server is idle' : 'Each server waits for your tap'}
        on={state.auto}
        turn={(on) => void updates.setAuto(on)}
      />
    </Section>
  )
}
