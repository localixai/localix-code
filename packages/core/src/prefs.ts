/**
 * The person's settings, kept by localixd for every client of it (`@localix-code/contracts`
 * `PREFS`): asked once the daemon is ready (`_ai.localix/prefs/get`), followed by what it says
 * when any client changes one (`_ai.localix/prefs/changed`), and changed by a page's `setting`
 * (`_ai.localix/prefs/set`). A change shows at once; the daemon's answer is the map that stays,
 * and a refused one is said and the map asked again. The model picked last, in a chat or for a
 * new one, goes first in the recent list (`models.recent`).
 */
import type { CoreIntent } from '@localix-code/contracts'
import { PREFS, fitsSetting, settingsOf, withRecentModel } from '@localix-code/contracts'

import type { CallError } from './link.ts'
import type { Tx } from './tx.ts'
import { call, emit, log } from './tx.ts'
import { obj } from './wire.ts'

/** The map in a result or a notification; anything else is an empty one. */
function mapOf(payload: unknown): Readonly<Record<string, unknown>> {
  const prefs = obj(payload)?.['prefs']
  return typeof prefs === 'object' && prefs !== null && !Array.isArray(prefs)
    ? (prefs as Readonly<Record<string, unknown>>)
    : {}
}

function show(tx: Tx, prefs: Readonly<Record<string, unknown>>): void {
  tx.state = { ...tx.state, prefs }
  emit(tx, { op: 'settings', settings: settingsOf(prefs) })
}

/** One key set: shown at once and sent; the daemon's answer is the map that stays. */
function put(tx: Tx, key: string, value: unknown): void {
  show(tx, { ...tx.state.prefs, [key]: value })
  call(tx, '_ai.localix/prefs/set', { key, value }, { kind: 'pref' })
}

export function askPrefs(tx: Tx): void {
  call(tx, '_ai.localix/prefs/get', {}, { kind: 'prefs' })
}

export function onPrefs(tx: Tx, payload: unknown): void {
  show(tx, mapOf(payload))
}

export function onPrefsFailed(tx: Tx, error: CallError): void {
  log(tx, 'warn', `the settings could not be read from localixd: ${error.message}`)
}

export function onPrefFailed(tx: Tx, error: CallError): void {
  log(tx, 'warn', `a setting could not be kept: ${error.message}`)
  askPrefs(tx)
}

export function onSettingIntent(
  tx: Tx,
  intent: Extract<CoreIntent, { readonly type: 'setting' }>,
): void {
  if (!fitsSetting(intent.field, intent.value)) {
    return log(tx, 'warn', `the setting '${intent.field}' does not take that value`)
  }
  put(tx, PREFS[intent.field].key, intent.value)
}

/** A model picked: first in the recent list, kept for every client. */
export function noteModel(tx: Tx, value: string): void {
  const recent = tx.state.view.settings.recentModels
  if (recent[0] === value) return
  put(tx, PREFS.recentModels.key, withRecentModel(recent, value))
}
