/**
 * Lines a file is to be shown at, asked from outside its editor (a chat's link to `a.ts:12`): the
 * editor of that file selects them and scrolls them into the middle once its text is there, then
 * clears the ask. One ask at a time: a later one replaces the one not yet shown. Open as Text asks
 * the same way for a drawn file's text alone (an svg's): the editor turns to its text once. Each
 * asks by the file's key in its project (`lib/project-key.ts`): a file that never opened leaves its
 * ask waiting, and another project's file of the same path does not take it.
 */
import type { Lines } from '@localix-code/contracts'
import { useSyncExternalStore } from 'react'

export interface GoTo {
  readonly id: string
  readonly lines: Lines
}

let pending: GoTo | null = null
const listeners = new Set<() => void>()

const tell = (): void => {
  for (const listener of listeners) listener()
}

/** Asks the editor of the file of key `id` to show `lines`. */
export function goTo(id: string, lines: Lines): void {
  pending = { id, lines }
  tell()
}

/** The ask has been shown: no editor shows it again. */
export function shown(ask: GoTo): void {
  if (pending !== ask) return
  pending = null
  tell()
}

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** The ask for the file of key `id` not yet shown, or null. */
export function useGoTo(id: string): GoTo | null {
  const now = useSyncExternalStore(subscribe, () => pending)
  return now !== null && now.id === id ? now : null
}

let textAsked: string | null = null

/** Asks the editor of the file of key `id`, drawn first, to show its text. */
export function askText(id: string): void {
  textAsked = id
  tell()
}

/** The text of the file of key `id` has been shown: the ask is cleared. */
export function textShown(id: string): void {
  if (textAsked !== id) return
  textAsked = null
  tell()
}

/** Whether the text of the file of key `id` was asked for and not yet shown. */
export function useTextAsked(id: string): boolean {
  return useSyncExternalStore(subscribe, () => textAsked) === id
}
