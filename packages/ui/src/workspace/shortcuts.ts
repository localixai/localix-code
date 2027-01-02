/**
 * The person's own chords for the workspace's shortcuts, kept in this browser ('lx-shortcuts', a
 * setting of the preferences' owner, `lib/preferences.ts`, so every window follows a change):
 * each changed shortcut's id with its chord, or null where the person removed it. A shortcut's
 * binding is the person's chord, else the table's default (`key-table.ts`). While Settings
 * records a chord, `recording` is set, and the workspace's own keys stand aside.
 */
import { useSyncExternalStore } from 'react'

import { keptSetting } from '../lib/preferences.ts'

import type { Pressed, WorkspaceKey, WorkspaceKeyId } from './key-table.ts'
import {
  equalChord,
  isChord,
  isRow,
  onMac,
  partOfCode,
  sameChord,
  WORKSPACE_KEYS,
} from './key-table.ts'

/** Every shortcut's chord in effect, null where it has none. */
export type Bindings = Readonly<Record<WorkspaceKeyId, string | null>>
type Overrides = Partial<Record<WorkspaceKeyId, string | null>>

const KNOWN = new Map<string, WorkspaceKey>(WORKSPACE_KEYS.map((key) => [key.id, key]))

/** Whether `keys` may be kept for the shortcut `id`: a row takes a row, the others a key. */
function fits(id: string, keys: unknown): boolean {
  const key = KNOWN.get(id)
  if (key === undefined) return false
  if (keys === null) return true
  return typeof keys === 'string' && isChord(keys) && keys.endsWith('+digit') === isRow(key)
}

/** Shortcuts that had another id, by that. */
const RENAMED: Readonly<Record<string, string>> = { 'open-wing': 'open-small' }

/** The kept overrides, each checked: an unknown id or a chord this grammar cannot read is dropped. */
function decode(raw: string | null): Overrides {
  let kept: unknown = {}
  try {
    kept = JSON.parse(raw ?? '{}')
  } catch {
    kept = {}
  }
  if (typeof kept !== 'object' || kept === null) return {}
  const all = Object.entries(kept).map(([id, keys]) => [RENAMED[id] ?? id, keys] as const)
  const entries = all.filter(([id, keys]) => fits(id, keys))
  return Object.fromEntries(entries) as Overrides
}

const bindingsOf = (overrides: Overrides): Bindings =>
  Object.fromEntries(
    WORKSPACE_KEYS.map((key) => [key.id, key.id in overrides ? overrides[key.id] : key.keys]),
  ) as Record<WorkspaceKeyId, string | null>

interface Snapshot {
  readonly overrides: Overrides
  readonly bound: Bindings
}

const kept = keptSetting('lx-shortcuts', decode, JSON.stringify)
let now: Snapshot | null = null

/** The overrides and the bindings they give, made again only when the overrides change. */
const snapshot = (): Snapshot => {
  const overrides = kept.read()
  if (now?.overrides !== overrides) now = { overrides, bound: bindingsOf(overrides) }
  return now
}

const keep = (overrides: Overrides): void => kept.write(overrides)

/** Every shortcut's chord in effect now. */
export const bindings = (): Bindings => snapshot().bound

/** Gives `id` the chord `keys`, or none with null; the table's own chord is no override. */
export function bindKey(id: WorkspaceKeyId, keys: string | null): void {
  const { [id]: _, ...rest } = snapshot().overrides
  keep(keys !== null && isDefault(id, keys) ? rest : { ...rest, [id]: keys })
}

/** Puts `id` back on the table's chord. */
export function resetKey(id: WorkspaceKeyId): void {
  const { [id]: _, ...rest } = snapshot().overrides
  keep(rest)
}

/** Puts every shortcut back on the table's chord. */
export const resetKeys = (): void => keep({})

/** Gives `keys` to `id`, taking it from `owner`, which is left with none. */
export function moveKey(id: WorkspaceKeyId, keys: string, owner: WorkspaceKeyId): void {
  const { [id]: _, ...rest } = snapshot().overrides
  keep({ ...rest, [owner]: null, ...(isDefault(id, keys) ? {} : { [id]: keys }) })
}

/** Whether `keys` is the table's own chord for `id`, as this system presses it. */
const isDefault = (id: WorkspaceKeyId, keys: string): boolean =>
  equalChord(keys, WORKSPACE_KEYS.find((key) => key.id === id)?.keys ?? '', onMac())

/** Calls `listener` whenever a chord changes (the app's menus are made again); answers the stop. */
export const followBindings = (listener: () => void): (() => void) => kept.watch(listener)

/** The bindings in effect, and whether a shortcut differs from the table, read live. */
export function useShortcuts() {
  const { bound, overrides } = useSyncExternalStore(followBindings, snapshot)
  return { bound, changed: (id: WorkspaceKeyId) => id in overrides }
}

/** The shortcuts other than `id` whose chord shares a press with `keys`. */
export const clashes = (
  id: WorkspaceKeyId,
  keys: string,
  bound: Bindings,
  mac: boolean,
): readonly WorkspaceKey[] =>
  WORKSPACE_KEYS.filter((key) => {
    const theirs = bound[key.id]
    return key.id !== id && theirs !== null && sameChord(theirs, keys, mac)
  })

let recordingNow = false

/** Whether Settings is recording a chord: the workspace's keys then do nothing. */
export const recording = (): boolean => recordingNow

/** Settings starts or stops recording a chord. */
export const setRecording = (on: boolean): void => {
  recordingNow = on
}

/**
 * The chord a press records, or null when it is not one: ⌘, ⌃ or ⌥ must be held (off a Mac, Ctrl
 * or Alt; the system key there is the system's). A row of places (`row`) takes a digit 1…9 and
 * records the row, `digit`. Parts in the order ⌃⌥⇧⌘ the table writes.
 */
export function chordOf(pressed: Pressed, mac: boolean, row: boolean): string | null {
  const digit = /^Digit[1-9]$/.test(pressed.code)
  if (row && !digit) return null
  const key = row ? 'digit' : partOfCode(pressed.code)
  if (key === null) return null
  const mods = mac
    ? { ctrl: pressed.ctrlKey, alt: pressed.altKey, cmd: pressed.metaKey }
    : { ctrl: false, alt: pressed.altKey, cmd: pressed.ctrlKey }
  if (!mac && pressed.metaKey) return null
  if (!(mods.ctrl || mods.alt || mods.cmd)) return null
  const parts = [
    mods.ctrl ? 'ctrl' : null,
    mods.alt ? 'alt' : null,
    pressed.shiftKey ? 'shift' : null,
    mods.cmd ? 'cmd' : null,
    key,
  ]
  return parts.filter((part) => part !== null).join('+')
}
