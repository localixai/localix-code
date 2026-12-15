/**
 * Lines a file is to be shown at, asked from outside its editor (a chat's link to `a.ts:12`): the
 * editor of that file selects them and scrolls them into the middle once its text is there, then
 * clears the ask. One ask at a time: a later one replaces the one not yet shown. Open as Text asks
 * the same way for a drawn file's text alone (an svg's): the editor turns to its text once.
 */
import type { Lines } from '@localix-code/contracts'
import { useSyncExternalStore } from 'react'

export interface GoTo {
  readonly path: string
  readonly lines: Lines
}

let pending: GoTo | null = null
const listeners = new Set<() => void>()

const tell = (): void => {
  for (const listener of listeners) listener()
}

/** Asks the editor of `path` to show `lines`. */
export function goTo(path: string, lines: Lines): void {
  pending = { path, lines }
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

/** The ask for `path` not yet shown, or null. */
export function useGoTo(path: string): GoTo | null {
  const now = useSyncExternalStore(subscribe, () => pending)
  return now !== null && now.path === path ? now : null
}

let textAsked: string | null = null

/** Asks the editor of `path`, drawn first, to show its text. */
export function askText(path: string): void {
  textAsked = path
  tell()
}

/** The text of `path` has been shown: the ask is cleared. */
export function textShown(path: string): void {
  if (textAsked !== path) return
  textAsked = null
  tell()
}

/** Whether the text of `path` was asked for and not yet shown. */
export function useTextAsked(path: string): boolean {
  return useSyncExternalStore(subscribe, () => textAsked) === path
}
