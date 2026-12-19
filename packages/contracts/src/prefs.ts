/**
 * The person's settings that every client of a localixd shares: kept by the daemon
 * (`_ai.localix/prefs/*`) under these keys, so a change in one client shows in every other, on
 * every device connected to the same localixd. The daemon stores any JSON under a key; what each
 * key holds is said here, by its decoder, and a value that does not decode reads as the key's
 * default. A key's first part says whose it is: `chat`, `models`, `git` are every client's; a
 * product's own settings take a name of their own (`desktop.…` for Localix Code) and are shared by
 * each copy of that product.
 */
import { array, boolean, string } from './decode.ts'
import type { Decoder } from './decode.ts'
import type { CommandNotice, NotificationMode, PageFlags, SettingsView } from './state.ts'
import { COMMAND_NOTICES, NOTIFICATION_MODES } from './state.ts'

/** A setting by its place in the view. */
export type SettingField = keyof SettingsView

interface Pref<F extends SettingField> {
  /** The daemon's key: dotted, lower case. */
  readonly key: string
  readonly fallback: SettingsView[F]
  readonly read: Decoder<SettingsView[F]>
}

/** Where a page flag lives in the daemon's map: `page.<flag>`, true while it is on. */
export const PAGE_FLAG_PREFIX = 'page.'

/** A flag's name: dotted parts of `a-z`, `0-9` and `-`, each starting with a letter. */
const FLAG_NAME = /^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)*$/

/** The longest a daemon key is (`_ai.localix/prefs/set`): a flag's name leaves room for its prefix. */
const PREF_KEY_MAX = 64

/** Whether `name` can be a page flag: a daemon key once it has its prefix. */
export function isFlagName(name: string): boolean {
  return FLAG_NAME.test(name) && PAGE_FLAG_PREFIX.length + name.length <= PREF_KEY_MAX
}

/** The flags that are on in the daemon's map: every `page.` key that holds `true`. */
export function flagsOf(prefs: Readonly<Record<string, unknown>>): PageFlags {
  const on: Record<string, true> = {}
  for (const [key, value] of Object.entries(prefs)) {
    if (key.startsWith(PAGE_FLAG_PREFIX) && value === true)
      on[key.slice(PAGE_FLAG_PREFIX.length)] = true
  }
  return on
}

/** The most recent models kept: the picker's recent menu shows these. */
export const MAX_RECENT_MODELS = 8

const recent: Decoder<readonly string[]> = (input) => {
  const list = array(string)(input)
  return list === null ? null : list.slice(0, MAX_RECENT_MODELS)
}

const MAX_RECENT_MODES = 16

const recentModes: Decoder<Readonly<Record<string, string>>> = (input) => {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return null
  const out: Record<string, string> = {}
  let count = 0
  for (const [key, value] of Object.entries(input)) {
    if (count >= MAX_RECENT_MODES) break
    if (typeof key === 'string' && key !== '' && typeof value === 'string' && value !== '') {
      out[key] = value
      count += 1
    }
  }
  return out
}

const notice: Decoder<CommandNotice> = (input) =>
  COMMAND_NOTICES.find((choice) => choice === input) ?? null

const notificationMode: Decoder<NotificationMode> = (input) =>
  NOTIFICATION_MODES.find((choice) => choice === input) ?? null

/** The least a command runs, in milliseconds, for its end to be told; null: never told. */
export const NOTICE_AFTER_MS: { readonly [N in CommandNotice]: number | null } = {
  '10s': 10_000,
  '30s': 30_000,
  '1m': 60_000,
  '5m': 300_000,
  off: null,
}

export const PREFS: { readonly [F in SettingField]: Pref<F> } = {
  enterSends: { key: 'chat.enter-sends', fallback: true, read: boolean },
  showThoughts: { key: 'chat.show-thoughts', fallback: false, read: boolean },
  implicitContext: { key: 'chat.implicit-context', fallback: true, read: boolean },
  recentModels: { key: 'models.recent', fallback: [], read: recent },
  recentModes: { key: 'chat.modes', fallback: {}, read: recentModes },
  commitInstructions: { key: 'git.commit-instructions', fallback: '', read: string },
  // Named `desktop.` from where it began; one setting for every copy of Localix Code on this
  // localixd, so the key stays.
  commandNotice: { key: 'desktop.command-notice', fallback: '30s', read: notice },
  notifications: { key: 'desktop.notifications', fallback: 'all', read: notificationMode },
}

export const SETTING_FIELDS = Object.keys(PREFS) as readonly SettingField[]

function fieldOf<F extends SettingField>(
  field: F,
  prefs: Readonly<Record<string, unknown>>,
): SettingsView[F] {
  const pref = PREFS[field]
  const raw = prefs[pref.key]
  return raw === undefined ? pref.fallback : (pref.read(raw) ?? pref.fallback)
}

/** The settings the daemon's map holds, each key it lacks or holds wrongly at its default. */
export function settingsOf(prefs: Readonly<Record<string, unknown>>): SettingsView {
  return {
    enterSends: fieldOf('enterSends', prefs),
    showThoughts: fieldOf('showThoughts', prefs),
    implicitContext: fieldOf('implicitContext', prefs),
    recentModels: fieldOf('recentModels', prefs),
    recentModes: fieldOf('recentModes', prefs),
    commitInstructions: fieldOf('commitInstructions', prefs),
    commandNotice: fieldOf('commandNotice', prefs),
    notifications: fieldOf('notifications', prefs),
  }
}

/** Every setting at its default: what a client shows before the daemon answers. */
export const DEFAULT_SETTINGS: SettingsView = settingsOf({})

/** Whether `value` is what `field` holds: a page's or a host's value is checked before it is kept. */
export function fitsSetting(field: SettingField, value: unknown): boolean {
  return PREFS[field].read(value) !== null
}

/** The recent list with `value` first, at most `MAX_RECENT_MODELS`. */
export function withRecentModel(list: readonly string[], value: string): readonly string[] {
  return [value, ...list.filter((entry) => entry !== value)].slice(0, MAX_RECENT_MODELS)
}

/** The recent modes map with `harness` updated to `value`, bounded to `MAX_RECENT_MODES`. */
export function withRecentMode(
  modes: Readonly<Record<string, string>>,
  harness: string,
  value: string,
): Readonly<Record<string, string>> {
  const entries = Object.entries(modes).filter(([key]) => key !== harness)
  entries.unshift([harness, value])
  return Object.fromEntries(entries.slice(0, MAX_RECENT_MODES))
}

/** What a page changes of what localixd keeps for every client. */
export type PrefIntent =
  /** A setting changed in a page (`SETTING_FIELDS`). */
  | { readonly type: 'setting'; readonly field: SettingField; readonly value: unknown }
  /** A page flag set or cleared, kept as `page.<name>`. */
  | { readonly type: 'flag'; readonly name: string; readonly on: boolean }
