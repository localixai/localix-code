/**
 * Which tab a side panel belongs to. A chat sits beside one tab: the service worker opens the
 * panel for that tab with its id in the panel's address, and the panel reads it back. A panel
 * opened without one (from Chrome's own side panel menu) takes the tab in front of its window.
 */
import { PAGES } from './manifest.ts'

/** The panel's address for a tab. */
export const panelPath = (tab: number): string => `${PAGES.panel}?tab=${tab}`

/** The tab named in a panel's query string, or null when it names none or not a tab's id. */
export function tabOf(search: string): number | null {
  const said = new URLSearchParams(search).get('tab')
  if (said === null || !/^\d+$/.test(said)) return null
  const tab = Number(said)
  return Number.isSafeInteger(tab) ? tab : null
}
