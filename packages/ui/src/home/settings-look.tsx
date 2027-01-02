/**
 * Settings' Appearance and Terminal sections (TERM-121): what this window looks like (the colour
 * mode, the transparency where the window has glass, the interface and code fonts, the
 * terminals' size with a sample, under a finger the text's size and the hand's touches) and how
 * its terminals take keys and draw code (Option as Meta, ligatures). What is set here is this
 * device's (`lib/preferences.ts`); a finished command's notice is localixd's, for every client.
 */
import type { CommandNotice, NotificationMode } from '@localix-code/contracts'
import { DEFAULT_SETTINGS } from '@localix-code/contracts'
import { SettingsRow, SettingsSection } from '@localix-code/ui-kit'

import { useState } from 'react'
import { Button } from '../controls/button.tsx'
import { useHost } from '../host.tsx'
import type { Preferences } from '../lib/preferences.ts'
import {
  CODE_FONTS,
  DEFAULTS,
  OPTION_METAS,
  setPreference,
  UI_FONTS,
  usePreferences,
} from '../lib/preferences.ts'
import { useCoarse } from '../lib/screen.ts'
import { useSlots } from '../slots.tsx'
import { SwitchRow } from '../controls/setting-rows.tsx'
import { HapticsRow, TextSizeRow } from './settings-app.tsx'
import type { Choices } from './settings-controls.tsx'
import { Choice, ColorMode, FontSize } from './settings-controls.tsx'
import { Transparency } from './settings-glass.tsx'

const OPTION_WORDS = {
  left: 'Left Option',
  right: 'Right Option',
  both: 'Both',
  off: 'Off',
} as const

/** Which events trigger native system notifications outside the window. */
const NOTIFICATION_WORDS: Choices = [
  ['all', 'All'],
  ['waiting', 'Questions Only'],
  ['off', 'Off'],
]

/**
 * Alerts: which events send native system notices when away from a chat (completed
 * replies, questions and terminals; questions only; or off). Shared by localixd across clients.
 */
export function NotificationsSetting({ value }: { readonly value: NotificationMode }) {
  const host = useHost()
  return (
    <Choice
      title="Alerts"
      note="System notices when you are away from a chat: finished replies, questions and terminals."
      value={value}
      initial={DEFAULT_SETTINGS.notifications}
      choices={NOTIFICATION_WORDS}
      set={(next) => host.post({ type: 'setting', field: 'notifications', value: next })}
    />
  )
}

/**
 * Browser notification permission row: lets web/PWA users grant browser Notification permission
 * directly from Settings when alerts are on. Only where the page is in a browser that asks for it
 * (`Slots.browserAlerts`): an app's notices are its system's.
 */
export function BrowserAlertsSetting({ mode }: { readonly mode: NotificationMode }) {
  const available =
    typeof Notification !== 'undefined' && typeof Notification.requestPermission === 'function'
  const { browserAlerts } = useSlots()
  const [permission, setPermission] = useState<NotificationPermission>(() =>
    available ? Notification.permission : 'denied',
  )
  if (browserAlerts !== true || !available || mode === 'off') return null
  const ask = () => {
    void Promise.resolve(Notification.requestPermission()).then(
      (next) => setPermission(next),
      () => undefined,
    )
  }
  const detail =
    permission === 'granted'
      ? 'This browser may show alerts while the tab is in the background.'
      : permission === 'denied'
        ? 'Blocked in this browser’s site settings.'
        : 'Allow this browser to show alerts while the tab is in the background.'
  return (
    <SettingsRow label="Browser alerts" hint={detail} inline>
      {permission === 'default' ? (
        <Button small look="quiet" onClick={ask}>
          Allow
        </Button>
      ) : null}
    </SettingsRow>
  )
}

/** When a finished command is told, in every copy of Localix Code's words. */
const NOTICE_WORDS: Choices = [
  ['10s', 'After 10 Seconds'],
  ['30s', 'After 30 Seconds'],
  ['1m', 'After 1 Minute'],
  ['5m', 'After 5 Minutes'],
  ['off', 'Never'],
]

/**
 * Finished commands: how long a command typed in a terminal the person was not looking at runs
 * before its end is news (the Event Center, and the system's notice where the host gives one).
 * localixd keeps it for every client, so every window and app on it shares it.
 */
export function FinishedCommands({ value }: { readonly value: CommandNotice }) {
  const host = useHost()
  return (
    <Choice
      title="Finished commands"
      note="A terminal out of sight says when a command ends, if it ran this long."
      value={value}
      initial={DEFAULT_SETTINGS.commandNotice}
      choices={NOTICE_WORDS}
      set={(next) => host.post({ type: 'setting', field: 'commandNotice', value: next })}
    />
  )
}

const names = (fonts: Readonly<Record<string, { readonly name: string }>>): Choices =>
  Object.entries(fonts).map(([key, font]) => [key, font.name] as const)

export function AppearanceSection() {
  const prefs = usePreferences()
  const touch = useCoarse()
  const { app } = useSlots()
  return (
    <SettingsSection>
      <ColorMode theme={prefs.theme} />
      <Transparency />
      <Choice
        title="Interface font"
        note="The tabs, the bar and these pages."
        value={prefs.uiFont}
        initial={DEFAULTS.uiFont}
        choices={names(UI_FONTS)}
        set={(value) => setPreference('uiFont', value as Preferences['uiFont'])}
      />
      <Choice
        title="Code font"
        note="Terminals, files and code; a font not installed falls back to the system’s."
        value={prefs.codeFont}
        initial={DEFAULTS.codeFont}
        choices={names(CODE_FONTS)}
        set={(value) => setPreference('codeFont', value as Preferences['codeFont'])}
      />
      <FontSize />
      {/* Under a finger, the text's size; where the app plays the hand's touches, those too. */}
      {touch ? <TextSizeRow /> : null}
      {app?.haptics === true ? <HapticsRow /> : null}
    </SettingsSection>
  )
}

/** How the terminals take the keys and draw code. Option as Meta is a keyboard's Option key's
 *  setting: a screen under a finger has no such key, and is not offered it. */
export function TerminalSection() {
  const prefs = usePreferences()
  const touch = useCoarse()
  return (
    <SettingsSection>
      {touch ? null : (
        <Choice
          title="Option key as Meta"
          note="Option and a key send Escape and the key, as shells and editors expect; an Option that is not Meta types its characters."
          value={prefs.optionMeta}
          initial={DEFAULTS.optionMeta}
          choices={OPTION_METAS.map((each) => [each, OPTION_WORDS[each]] as const)}
          set={(value) => setPreference('optionMeta', value as Preferences['optionMeta'])}
        />
      )}
      <SwitchRow
        name="Ligatures"
        detail="Letters the code font joins, such as -> and !=, drawn joined."
        on={prefs.ligatures}
        toggle={() => setPreference('ligatures', !prefs.ligatures)}
      />
    </SettingsSection>
  )
}
