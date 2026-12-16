/**
 * This window's place among the page's windows (TERM-120, desktop-parity row 13): the first
 * window has no name, every other one is opened with its own (`?window=w2`, the app's window
 * label, or a browser window's), so each keeps its own tabs and panes under its own keys in the
 * one storage. A tab torn out of another window comes in the address too (`carry`), with its
 * work session, and opens in front here; the window it left has closed it. One owner of each:
 * the window's name is this module's, its tabs are its docs store's.
 */
import type { Route } from '@localix-code/contracts'
import { sessionId } from '@localix-code/contracts'
import type { Carry, DocsStore } from '@localix-code/ui'
import { carryOf, opened } from '@localix-code/ui'

/** This window's name from its address; null for the first window. */
export function windowOf(search: string): string | null {
  const name = new URLSearchParams(search).get('window')
  return name !== null && /^[a-z0-9-]{1,32}$/.test(name) ? name : null
}

/** A key of this window's own: the first window's as it always was, another's with its name. */
export const keyed = (key: string, window: string | null): string =>
  window === null ? key : `${key}@${window}`

/** The tab carried into this window, read from its address; none for a window opened empty. */
export const carriedOf = (search: string): Carry | null =>
  carryOf(new URLSearchParams(search).get('carry'))

/** The address part that carries `carry` to a new window; empty for none. */
export const carryPart = (carry: Carry | null): string =>
  carry === null ? '' : `carry=${encodeURIComponent(JSON.stringify(carry))}`

/** The route a carried tab opens in: its work session's chat, or the new chat's; with no tab,
 *  the chat carried with its project (`machine-location.ts`), if one is. */
export function routeOf(carry: Carry | null, chosen: string | null = null): Route | null {
  if (carry === null) {
    const chat = chosen === null ? null : sessionId(chosen)
    return chat === null ? null : { kind: 'session', session: chat }
  }
  const chat = carry.session === 'new' ? null : sessionId(carry.session)
  return chat === null ? { kind: 'home' } : { kind: 'session', session: chat }
}

/** The carried tab put in front of its work session's tabs in this window. */
export function openCarried(docs: DocsStore, carry: Carry | null): void {
  if (carry !== null) docs.change(carry.session, (now) => opened(now, carry.doc))
}

/** A new window's name in a browser, where no shell names it: unique enough for one person. */
const browserWindowName = (): string => `b${Date.now().toString(36)}`

/** A browser's new window: this page again, with its own name and what it carries. */
export function openBrowserWindow(carry: Carry | null, here: Location = location): void {
  const query = [`window=${browserWindowName()}`, carryPart(carry)].filter(Boolean).join('&')
  window.open(`${here.origin}${here.pathname}?${query}`, '_blank', 'noopener')
}
