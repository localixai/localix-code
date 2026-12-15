/**
 * The device's in-app browser (TERM-136): the platform's web pages, set once as the platform
 * starts (`startPlatform`), null where it has none (a browser). Pages are the device's, not a
 * machine's: every window the app draws has them, whichever machine it shows and however that is
 * reached (the Mac's own localixd, the phone's own server, an account's machine through the
 * relay). The window reads them for its page tabs (`MachineApp`) and for a page chip as a message
 * goes (`machine-window.ts`). The agents' hands in them are not here: they are given only to the
 * window that has them (the Mac's, `pageProbes`).
 */
import type { WebPages } from '@localix-code/ui'

let shown: WebPages | null = null

/** The device's pages from now on; null where the platform has none. */
export const setDevicePages = (pages: WebPages | null): void => {
  shown = pages
}

/** The device's pages; null where it has none. */
export const devicePages = (): WebPages | null => shown
