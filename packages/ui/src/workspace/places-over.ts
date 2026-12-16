/**
 * Which of the phone drawer's two pages of places stands over its pages: the machine in use's
 * projects (`places-page.tsx`), or the account's machines one step up from it
 * (`machines-over.tsx`). The drawer's switch puts the projects there; that page's ‹ goes up to
 * the machines, whose ‹ leaves; Back and Escape go to the page shown before (`backPlaces`), and
 * the drawer shutting takes all off (`phone-drawer.tsx`, `phone-work.ts`). One short history for
 * the whole page, as Settings keeps its section's page over its list (`home/settings-at.ts`).
 */
import { useSyncExternalStore } from 'react'

export type PlacesAt = 'projects' | 'machines'

const NONE: readonly PlacesAt[] = []
let shown: readonly PlacesAt[] = NONE
const listeners = new Set<() => void>()

function put(next: readonly PlacesAt[]): void {
  if (next === shown || (next.length === 0 && shown.length === 0)) return
  shown = next.length === 0 ? NONE : next
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Puts the projects page over the drawer's pages (`true`), or takes every page off. */
export function putPlacesOver(next: boolean): void {
  put(next ? ['projects'] : NONE)
}

/** Shows `page` over the one shown; a page shown just before is gone back to, never stacked. */
export function showPlaces(page: PlacesAt): void {
  if (shown.at(-1) === page) return
  put(shown.at(-2) === page ? shown.slice(0, -1) : [...shown, page])
}

/** One step back: the page shown before, or the drawer's own pages. */
export function backPlaces(): void {
  put(shown.slice(0, -1))
}

/** The page of places shown now; null with none. */
export const placesAt = (): PlacesAt | null => shown.at(-1) ?? null

/** Whether a page of places stands over the drawer's pages. */
export function usePlacesOver(): boolean {
  return usePlacesAt() !== null
}

/** The page of places shown; null with none. */
export function usePlacesAt(): PlacesAt | null {
  return useSyncExternalStore(subscribe, placesAt, () => null)
}
