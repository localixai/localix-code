/**
 * Whether the sheet of where the person works stands open (`where-sheet.tsx`). Two things open
 * it, the phone drawer's top line and the project's pill over the composer (`dock/git-chips.tsx`),
 * and one sheet draws it: the window's crumbs mount it and say so (`useWhereMount`), so the pill
 * shows only where a sheet will answer it. Kept outside the window, so it outlives the window's
 * own parts being drawn again.
 */
import { useEffect, useSyncExternalStore } from 'react'

let shown = false
let mounted = 0
const listeners = new Set<() => void>()

function tell(): void {
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Opens the sheet. */
export function openWhere(): void {
  if (shown) return
  shown = true
  tell()
}

/** Shuts the sheet. */
export function closeWhere(): void {
  if (!shown) return
  shown = false
  tell()
}

/** Whether the sheet stands open. */
export const whereShown = (): boolean => shown

/** Whether the sheet stands open, as it changes. */
export function useWhere(): boolean {
  return useSyncExternalStore(subscribe, whereShown, () => false)
}

/** Says, while the caller is mounted, that a sheet will answer `openWhere`. */
export function useWhereMount(): void {
  useEffect(() => {
    mounted += 1
    tell()
    return () => {
      mounted -= 1
      tell()
    }
  }, [])
}

/** Whether a sheet answers `openWhere` in this page. */
export function useWhereAnswered(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => mounted > 0,
    () => false,
  )
}
