/**
 * The platform the page runs on, chosen once (the shell's when the page is inside it, else the
 * browser's), and what it gives started: each capability that is there, none that is not.
 */
import type { PageStore } from '@localix-code/ui'
import {
  followDrops,
  setComputerFiles,
  setFileSaver,
  setMediaStream,
  setClipboardReader,
  takeAnywhereKeys,
  setTouchPlayer,
  setMicrophone,
  setSmallWindow,
  watchCues,
  watchLinks,
} from '@localix-code/ui'

import { mediaWay } from '../film/way.ts'
import { browserPlatform } from './browser.ts'
import { setDeviceLoopback, setDevicePages } from './device-pages.ts'
import type { Platform } from './port.ts'
import { inShell, shellCapabilities } from './shell.ts'
import type { SpotShell } from './tauri-spot.ts'
import { shellSpot, tauriPlatform } from './tauri.ts'
import { followGround } from './tauri-ground.ts'

export type { Platform } from './port.ts'

/** The platform this page runs on. */
export const currentPlatform = (): Platform =>
  inShell() ? tauriPlatform(shellCapabilities()) : browserPlatform

/** The window over other apps this page is (`index.html?card=1`, the shell's own small window); null
 *  where it is a window of the app. */
export const spotHere = (): SpotShell | null =>
  inShell() && new URLSearchParams(location.search).has('card') ? shellSpot() : null

/** Opens an address in the person's own browser (an agent's sign-in, the account's, About's
 *  links); refused where the platform opens none. */
export const browseOf =
  (platform: Pick<Platform, 'links'>) =>
  (url: string): Promise<void> =>
    platform.links === null ? Promise.reject(new Error('no browser')) : platform.links.open(url)

/** What is dropped on the page is known by its place on the computer, and brings the window the keys:
 *  the app's window, and the one over other apps. */
function takeDrops({ computerFiles }: Pick<Platform, 'computerFiles'>): void {
  if (computerFiles === null) return
  setComputerFiles(computerFiles)
  followDrops(computerFiles)
}

/** The same for the page of the window over other apps, which is no window of the app: a link opens in the person's browser, a
 *  file can be dropped, and what the system has not allowed is one press from where it is. */
export function startCardPlatform(
  platform: Pick<Platform, 'computerFiles' | 'links' | 'small' | 'microphone'>,
): void {
  const { links, small, microphone } = platform
  if (microphone !== null) setMicrophone(microphone)
  takeDrops(platform)
  if (links !== null) watchLinks(links)
  // The person's switch is told by the app's own window, which this one is made and gone by.
  if (small !== null) setSmallWindow({ ...small, on: () => undefined, full: () => undefined })
}

/** Starts each capability `platform` has; the chats' cues once a store is there. */
export function startPlatform(platform: Platform): {
  readonly cues: (store: PageStore) => () => void
} {
  const { haptics, links, backKey, ground, resume, look, keeper } = platform
  if (haptics !== null) setTouchPlayer(haptics)
  if (platform.clipboard !== null) setClipboardReader(platform.clipboard)
  if (links !== null) watchLinks(links)
  backKey?.()
  if (ground !== null) followGround(ground, true)
  if (look !== null) followGround(look)
  resume()
  platform.menuBar?.(keeper)
  if (platform.anywhereKey !== null) takeAnywhereKeys(platform.anywhereKey)
  if (platform.small !== null) setSmallWindow(platform.small)
  if (platform.microphone !== null) setMicrophone(platform.microphone)
  platform.followTitle?.()
  takeDrops(platform)
  setFileSaver(platform.saveFile)
  setDevicePages(platform.pages)
  setDeviceLoopback(platform.loopback)
  setMediaStream(mediaWay(platform.loopback))
  return {
    cues: (store) => (haptics === null ? () => undefined : watchCues(store)),
  }
}
