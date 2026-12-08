/**
 * The panel's side of a right-click's ask (`../asks.ts`): what waits under its tab's key is put
 * into the draft once, when the panel opens and whenever a new ask comes while it is open, then
 * taken away so a reload does not put it in again.
 */
import type { DraftPart } from '@localix-code/contracts'

import { askKey, isAsk } from '../asks.ts'

/** Hands each ask for `tab` to `insert` as it comes; the returned function stops it. */
export function takeAsks(tab: number, insert: (parts: readonly DraftPart[]) => void): () => void {
  const key = askKey(tab)
  const take = (value: unknown): void => {
    if (!isAsk(value)) return
    insert(value.parts)
    chrome.storage.session.remove(key).catch(() => undefined)
  }
  chrome.storage.session.get(key).then(
    (kept) => take(kept[key]),
    () => undefined,
  )
  const changed = (changes: Record<string, chrome.storage.StorageChange>, area: string): void => {
    if (area === 'session') take(changes[key]?.newValue)
  }
  chrome.storage.onChanged.addListener(changed)
  return () => chrome.storage.onChanged.removeListener(changed)
}
