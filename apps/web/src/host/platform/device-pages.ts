/**
 * The device's in-app browser (TERM-136): the platform's web pages, set once as the platform
 * starts (`startPlatform`), null where it has none (a browser). Pages are the device's, not a
 * machine's: every window the app draws has them, whichever machine it shows and however that is
 * reached (the Mac's own localixd, the phone's own server, an account's machine through the
 * relay). The window reads them for its page tabs (`MachineApp`) and for a page chip as a message
 * goes (`machine-window.ts`). The agents' hands in them are not here: they are given only to the
 * window that has them (the Mac's, `pageProbes`). Where the device can listen on its own loopback,
 * a computer elsewhere has the pages through its own ports (`farPagesOf`, TERM-165), the same for
 * every window onto it: which page holds which port outlives the window that opened it.
 */
import type { WebPages } from '@localix-code/ui'

import { carriersOf } from '../carriers.ts'
import { farPages } from '../far-pages.ts'
import type { FarPorts, Loopback } from '../far-ports.ts'
import { farPorts } from '../far-ports.ts'

let shown: WebPages | null = null

/** The device's pages from now on; null where the platform has none. */
export const setDevicePages = (pages: WebPages | null): void => {
  shown = pages
  far.clear()
}

/** The device's pages; null where it has none. */
export const devicePages = (): WebPages | null => shown

/** A computer elsewhere as this device's pages have it. */
interface Far {
  readonly ports: FarPorts
  /** Its name, as the newest window onto it gave it. */
  name: string
  /** The pages through its ports, made as a window first asks for them. */
  pages: WebPages | null
}

let loopback: Loopback | null = null
const far = new Map<string, Far>()

/** The device's own loopback from now on; null where the platform cannot listen on it. */
export const setDeviceLoopback = (own: Loopback | null): void => {
  loopback = own
  far.clear()
}

function farOf(device: string): Far | null {
  if (loopback === null) return null
  const kept = far.get(device) ?? {
    ports: farPorts(loopback, device, carriersOf(device)),
    name: '',
    pages: null,
  }
  far.set(device, kept)
  return kept
}

/** The device's pages as a window onto the computer `device`, named `name`, has them. */
export function farPagesOf(device: string, name: string): WebPages | null {
  const kept = farOf(device)
  if (shown === null || kept === null) return shown
  kept.name = name
  kept.pages ??= farPages(shown, kept.ports, () => kept.name)
  return kept.pages
}
