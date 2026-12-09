/**
 * The person's settings that every client of a localixd shares: kept by the daemon
 * (`_ai.localix/prefs/*`) under these keys, so a change in one client shows in every other, on
 * every device connected to the same localixd. The daemon stores any JSON under a key; what each
 * key holds is said here, by its decoder, and a value that does not decode reads as the key's
 * default. A key's first part says whose it is: `chat`, `models`, `git` are every client's; a
 * product's own settings take its name (`desktop.…`) and are shared by each copy of that product.
 */
import { array, boolean, string } from './decode.ts'
import type { Decoder } from './decode.ts'
import type { SettingsView } from './state.ts'

/** A setting by its place in the view. */
export type SettingField = keyof SettingsView

interface Pref<F extends SettingField> {
  /** The daemon's key: dotted, lower case. */
  readonly key: string
  readonly fallback: SettingsView[F]
  readonly read: Decoder<SettingsView[F]>
}

/** The most recent models kept: the picker's recent menu shows these. */
export const MAX_RECENT_MODELS = 8

const recent: Decoder<readonly string[]> = (input) => {
  const list = array(string)(input)
  return list === null ? null : list.slice(0, MAX_RECENT_MODELS)
}

export const PREFS: { readonly [F in SettingField]: Pref<F> } = {
  enterSends: { key: 'chat.enter-sends', fallback: true, read: boolean },
  showThoughts: { key: 'chat.show-thoughts', fallback: false, read: boolean },
  implicitContext: { key: 'chat.implicit-context', fallback: true, read: boolean },
  recentModels: { key: 'models.recent', fallback: [], read: recent },
  commitInstructions: { key: 'git.commit-instructions', fallback: '', read: string },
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
    commitInstructions: fieldOf('commitInstructions', prefs),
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
