/**
 * The shortcuts' search in Settings: a shortcut is found by its name, its group or its chord as
 * written, or by keys typed in words ("cmd d", "ctrl+shift+p", "option n"): the modifiers named
 * and at most one key. A row of places (`1…8`) is found by any digit of it.
 */
import type { WorkspaceKey } from '../workspace/key-table.ts'
import { splitChord } from '../workspace/key-table.ts'

const ASKED: Readonly<Record<string, string>> = {
  cmd: 'cmd',
  command: 'cmd',
  ctrl: 'ctrl',
  control: 'ctrl',
  alt: 'alt',
  option: 'alt',
  opt: 'alt',
  shift: 'shift',
}

interface KeysAsked {
  readonly mods: readonly string[]
  readonly key: string | null
}

/** What a search asks of the keys, when it reads as keys; more than one other word is a name. */
function queryKeys(typed: string): KeysAsked | null {
  const mods: string[] = []
  let key: string | null = null
  for (const word of typed.split(/[\s+]+/).filter(Boolean)) {
    const mod = ASKED[word]
    if (mod !== undefined) mods.push(mod)
    else if (key === null) key = word
    else return null
  }
  return mods.length > 0 || key !== null ? { mods, key } : null
}

/** Whether the chord `keys` holds every modifier asked and the key asked, on this system. */
function holds(keys: string, asked: KeysAsked, mac: boolean): boolean {
  const { held, key } = splitChord(keys, mac)
  // Off a Mac "ctrl" is the Ctrl key the person sees, which the chord's `cmd` stands for there.
  const mods = mac ? asked.mods : asked.mods.map((mod) => (mod === 'ctrl' ? 'cmd' : mod))
  const wanted = splitChord([...mods, 'x'].join('+'), mac).held
  if (![...wanted].every((one) => held.has(one))) return false
  if (asked.key === null || asked.key === key) return true
  return key === 'digit' && /^[1-8]$/.test(asked.key)
}

/** A shortcut as Settings lists it: the table's entry, its chord in effect, that chord written. */
export interface ListedKey {
  readonly key: WorkspaceKey
  readonly keys: string | null
  readonly written: string
}

/** Whether a listed shortcut answers the search `query`; one with no chord by its words alone. */
export function keyFound(query: string, listed: ListedKey, mac: boolean): boolean {
  const typed = query.trim().toLowerCase()
  if (!typed) return true
  const { key, keys, written } = listed
  if (`${key.title} ${written} ${key.group}`.toLowerCase().includes(typed)) return true
  const asked = queryKeys(typed)
  return asked !== null && keys !== null && holds(keys, asked, mac)
}
