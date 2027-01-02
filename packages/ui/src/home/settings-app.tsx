/**
 * What Settings adds under a finger (the text's size) and where the host is an app with more of
 * its own (`Slots.app`, the phone's and the Mac's app): the hand's touches on or off (where the
 * app plays them), the app's own updates with the one action that fits (Check, Update, Install,
 * Restart, Retry) and the download's bar, and About: the app's version (where the update's row does not say it), where the
 * app and the lab live, the phone's privacy policy, and the open-source programs the app carries, each opened outside the app.
 * A host with none of these gives none, and nothing of them shows.
 */
import type { ViewState } from '@localix-code/contracts'
import { CopyButton } from '../controls/copy-command.tsx'
import { appDetails } from './app-details.ts'
import { SettingsRow, SettingsSection } from '@localix-code/ui-kit'
import { useSyncExternalStore } from 'react'

import { Button } from '../controls/button.tsx'
import { ProgressBar } from '../controls/progress-bar.tsx'
import { DEFAULTS, setPreference, TEXT_SIZES, usePreferences } from '../lib/preferences.ts'
import type { AppUpdates, AppUpdateState } from './app-updates.ts'
import { updateAction, updateSaid } from './app-updates.ts'
import { SwitchRow } from '../controls/setting-rows.tsx'
import { Choice } from './settings-controls.tsx'

/** What an app gives Settings of its own. */
export interface AppSettings {
  readonly version: string
  /** What the browser or the shell says of itself and the system, for a report (`Copy Details`). */
  readonly device: string
  /** The app's own updates; null where its build takes none. */
  readonly updates: AppUpdates | null
  /** Whether the app plays the hand's touches, so they may be turned off. */
  readonly haptics: boolean
  /** Opens an address outside the app at once: the person chose it by its name. */
  readonly open: (url: string) => void
}

/** Where the app and the lab live. */
const LINKS = [
  { label: 'Website', detail: 'localix.ai/code', url: 'https://localix.ai/code' },
  { label: 'Localix Lab', detail: 'localix.ai', url: 'https://localix.ai' },
  {
    label: 'GitHub',
    detail: 'localixai/localix-code',
    url: 'https://github.com/localixai/localix-code',
  },
  { label: 'X', detail: '@localixai', url: 'https://x.com/localixai' },
] as const

/** The Android app's policy, which Google Play asks for inside the app too. */
const PRIVACY = {
  label: 'Privacy policy',
  detail: 'What the app touches, and where it goes',
  url: 'https://localix.ai/code/android-privacy',
} as const

/** About's links in this build: the policy is the phone's app's alone, and only that app is
 *  updated by the system's installer or by a store. */
const aboutLinks = (finish: AppUpdateState['finish'] | undefined) =>
  finish === 'installer' || finish === 'store' ? [...LINKS, PRIVACY] : LINKS

const SIZE_WORDS = { small: 'Small', default: 'Default', large: 'Large' } as const

/** The interface's text a step smaller or larger, under a finger. */
export function TextSizeRow() {
  const prefs = usePreferences()
  return (
    <Choice
      title="Text size"
      note="The chat, the lists and these pages."
      value={prefs.textSize}
      initial={DEFAULTS.textSize}
      choices={TEXT_SIZES.map((each) => [each, SIZE_WORDS[each]] as const)}
      set={(value) => setPreference('textSize', value as (typeof TEXT_SIZES)[number])}
    />
  )
}

/** The hand's touches, where the app plays them. */
export function HapticsRow() {
  const prefs = usePreferences()
  return (
    <SwitchRow
      name="Haptic feedback"
      detail="Taps, a message going, a reply’s start and end."
      on={prefs.haptics}
      toggle={() => setPreference('haptics', !prefs.haptics)}
    />
  )
}

function UpdatesSection({ updates }: { readonly updates: AppUpdates }) {
  const state = useSyncExternalStore(updates.subscribe, updates.snapshot)
  if (state === null) return null
  const action = updateAction(state)
  const run = action === 'Check' ? updates.check : updates.updateApp
  const { app } = state
  return (
    <SettingsSection title="Updates">
      <SettingsRow
        label={`Localix Code ${state.version}`}
        hint={
          <span role="status">
            {updateSaid(state, Date.now())}
            {'done' in app ? (
              <ProgressBar share={app.done} label={`Downloading ${app.to}`} />
            ) : null}
          </span>
        }
        inline
      >
        {action === null ? null : (
          <Button look={action === 'Check' ? 'quiet' : 'ink'} onClick={() => void run()}>
            {action}
          </Button>
        )}
      </SettingsRow>
    </SettingsSection>
  )
}

function LinkRow(props: {
  readonly label: string
  readonly detail: string
  readonly open: () => void
}) {
  return (
    <SettingsRow label={props.label} hint={props.detail} inline>
      <Button look="quiet" trail="chevron-right" onClick={props.open}>
        Open
      </Button>
    </SettingsRow>
  )
}

const NO_UPDATES = () => () => undefined
const NO_STATE = () => null

export function AppSections(props: { readonly app: AppSettings; readonly state: ViewState }) {
  const { app, state } = props
  // The version is said once: by the update's row where the app takes updates and knows where
  // they stand, else by About's own row.
  const { updates } = app
  const told = useSyncExternalStore(updates?.subscribe ?? NO_UPDATES, updates?.snapshot ?? NO_STATE)
  return (
    <>
      {updates === null ? null : <UpdatesSection updates={updates} />}
      <SettingsSection>
        {told === null ? (
          <SettingsRow label="Localix Code" hint={`Version ${app.version}`} inline>
            {null}
          </SettingsRow>
        ) : null}
        <SettingsRow
          label="Details for a report"
          hint="Versions and the connection, no names"
          inline
        >
          <CopyButton
            text={() => appDetails(app.version, app.device, state)}
            label="Copy Details"
            small={false}
            copy={undefined}
          />
        </SettingsRow>
        {aboutLinks(told?.finish).map((link) => (
          <LinkRow
            key={link.url}
            label={link.label}
            detail={link.detail}
            open={() => app.open(link.url)}
          />
        ))}
      </SettingsSection>
    </>
  )
}
