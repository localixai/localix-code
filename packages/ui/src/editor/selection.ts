/**
 * The lines selected in each open file's editor, by the file's path: what the workspace tells the
 * chat as the open file's selection (`editor`), as VS Code and the desktop tell theirs. A caret
 * alone selects nothing; a selection that ends at a line's start leaves that line out.
 */
import type { Lines } from '@localix-code/contracts'
import { useSyncExternalStore } from 'react'

const chosen = new Map<string, Lines>()
const listeners = new Set<() => void>()
let version = 0

/** The selection now in the editor of `path`: its lines, or null for a caret alone. */
export function selected(path: string, lines: Lines | null): void {
  const was = chosen.get(path)
  if (lines === null ? was === undefined : was?.start === lines.start && was.end === lines.end) {
    return
  }
  if (lines === null) chosen.delete(path)
  else chosen.set(path, lines)
  version += 1
  for (const listener of listeners) listener()
}

/** The lines a selection from offset `from` to `to` covers, by `lineAt` (1-based numbers). */
export function linesOf(
  from: number,
  to: number,
  lineAt: (offset: number) => { readonly number: number; readonly from: number },
): Lines | null {
  if (from === to) return null
  const start = lineAt(from).number
  const last = lineAt(to)
  const end = last.from === to && last.number > start ? last.number - 1 : last.number
  return { start, end }
}

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** The selection in the editor of `path`, as it changes; null when there is none. */
export function useSelected(path: string | null): Lines | null {
  useSyncExternalStore(subscribe, () => version)
  return path === null ? null : (chosen.get(path) ?? null)
}
