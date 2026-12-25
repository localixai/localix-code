/**
 * How this page plays a film of a computer (TERM-174): over the device's own loopback where the app's
 * shell listens on it, by the site's service worker in a browser, and not at all where a browser
 * allows neither (another app's own browser, a page that is not secure): a film is then read whole.
 */
import type { OpenStream } from '@localix-code/ui'

import type { Loopback } from '../far-ports.ts'
import { portDoor } from './port-door.ts'
import { Shelf } from './shelf.ts'
import type { Workers } from './worker-door.ts'
import { letWorkerGo, workerDoor } from './worker-door.ts'

declare const LOCALIX_RELEASE: string | undefined

export function mediaWay(loopback: Loopback | null): OpenStream | null {
  if (loopback !== null) return portDoor(loopback, new Shelf())
  if (typeof navigator === 'undefined') return null
  const { serviceWorker, locks } = navigator as Partial<Navigator>
  if (serviceWorker === undefined || locks === undefined) return null
  // By the release, as the page asks for its script: a cache on the way keeps a file for hours.
  const release = typeof LOCALIX_RELEASE === 'string' ? LOCALIX_RELEASE : 'dev'
  const workers: Workers = {
    container: serviceWorker,
    locks,
    script: `film-worker.js?v=${release}`,
    base: document.baseURI,
  }
  void letWorkerGo(workers).catch(() => undefined)
  return workerDoor(workers, new Shelf())
}
