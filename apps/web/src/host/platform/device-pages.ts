/**
 * The device's in-app browser (TERM-136): the platform's web pages, set once as the platform
 * starts (`startPlatform`), null where it has none (a browser). Pages are the device's, not a
 * machine's: every window the app draws has them, whichever machine it shows and however that is
 * reached (the Mac's own localixd, the phone's own server, an account's machine through the
 * relay). The window reads them for its page tabs (`MachineApp`) and for a page chip as a message
 * goes (`machine-window.ts`). The agents' hands in them are not here: they are given only to the
 * window that has them (the Mac's, `pageProbes`). Where the device can listen on its own loopback,
 * a computer elsewhere has the pages through its own ports (`farPagesOf`, TERM-165).
 */
import type { WebPages } from '@localix-code/ui'

import { farPages } from '../far-pages.ts'
import type { FarPorts, Loopback } from '../far-ports.ts'
import { farPorts } from '../far-ports.ts'

let shown: WebPages | null = null

/** The device's pages from now on; null where the platform has none. */
export const setDevicePages = (pages: WebPages | null): void => {
  shown = pages
}

/** The device's pages; null where it has none. */
export const devicePages = (): WebPages | null => shown

let loopback: Loopback | null = null
const far = new Map<string, FarPorts>()

/** The device's own loopback from now on; null where the platform cannot listen on it. */
export const setDeviceLoopback = (own: Loopback | null): void => {
  loopback = own
  far.clear()
}

/** The ports of the account's computer `device` on this device: one for every window onto it and
 *  every connection to it; null where this device listens for none. */
export function farPortsOf(device: string): FarPorts | null {
  if (loopback === null) return null
  const kept = far.get(device) ?? farPorts(loopback, device)
  far.set(device, kept)
  return kept
}

/** The device's pages as a window onto the computer `device`, named `name`, has them. */
export function farPagesOf(device: string, name: string): WebPages | null {
  const ports = farPortsOf(device)
  return shown === null || ports === null ? shown : farPages(shown, ports, name)
}
