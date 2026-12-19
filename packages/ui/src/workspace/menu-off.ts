/**
 * Which of the shortcut table's items do nothing now, so a menu bar greys them (docs/ui.md
 * "Unavailable items are dimmed in menu bar menus"): an item the workspace on the screen has no act
 * for (a folder opened, where the host opens none), and one whose act says it would do nothing
 * (Split Right where the pane in use is under two panes' least, Zoom Pane over a pane alone, Find
 * with nothing that finds holding the keys). Worked out again as the workspace draws and as the
 * keys move; told to whoever follows (the macOS menu bar) only when it changes.
 */
import { useEffect, useRef } from 'react'

import type { WorkspaceKeyId } from './key-table.ts'
import { WORKSPACE_KEYS } from './key-table.ts'
import type { KeyActs } from './use-workspace-keys.ts'

/** Whether each item does anything now; an item it leaves out does whenever it has an act. */
export type KeyAble = { readonly [K in WorkspaceKeyId]?: () => boolean }

/** The items that do nothing with `acts` and `able`, in the table's order. */
export const offOf = (acts: KeyActs, able: KeyAble): readonly WorkspaceKeyId[] =>
  WORKSPACE_KEYS.filter((key) => acts[key.id] === undefined || able[key.id]?.() === false).map(
    (key) => key.id,
  )

let off: readonly WorkspaceKeyId[] = []
let offKey = ''
const listeners = new Set<() => void>()

/** The items that do nothing now. */
export const menuOff = (): readonly WorkspaceKeyId[] => off

/** Calls `listener` whenever the items that do nothing change; answers the stop. */
export function followMenuOff(listener: () => void): () => void {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

function tell(next: readonly WorkspaceKeyId[]): void {
  const key = next.join()
  if (key === offKey) return
  off = next
  offKey = key
  for (const listener of listeners) listener()
}

/** Keeps `menuOff` true to the workspace on the screen: as it draws and as the keys move. */
export function useMenuOff(acts: KeyActs, able: KeyAble): void {
  const latest = useRef({ acts, able })
  latest.current = { acts, able }
  const next = offOf(acts, able)
  const key = next.join()
  const nextRef = useRef(next)
  nextRef.current = next
  useEffect(() => tell(nextRef.current), [key])
  useEffect(() => {
    const again = () => tell(offOf(latest.current.acts, latest.current.able))
    document.addEventListener('focusin', again)
    document.addEventListener('focusout', again)
    return () => {
      document.removeEventListener('focusin', again)
      document.removeEventListener('focusout', again)
    }
  }, [])
}
