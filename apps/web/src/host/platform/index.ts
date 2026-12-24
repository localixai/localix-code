/**
 * The platform the page runs on, chosen once (the shell's when the page is inside it, else the
 * browser's), and what it gives started: each capability that is there, none that is not.
 */
import type { PageStore } from '@localix-code/ui'
import {
  setComputerFiles,
  setFileSaver,
  setMediaStream,
  setClipboardReader,
  takeAnywhereKeys,
  setTouchPlayer,
  watchCues,
  watchLinks,
} from '@localix-code/ui'

import { mediaServer } from '../media-server.ts'
import { browserPlatform } from './browser.ts'
import { setDeviceLoopback, setDevicePages } from './device-pages.ts'
import type { Platform } from './port.ts'
import { inShell, shellCapabilities } from './shell.ts'
import { tauriPlatform } from './tauri.ts'
import { followGround } from './tauri-ground.ts'

export type { Platform } from './port.ts'

/** The platform this page runs on. */
export const currentPlatform = (): Platform =>
  inShell() ? tauriPlatform(shellCapabilities()) : browserPlatform

/** Opens an address in the person's own browser (an agent's sign-in, the account's, About's
 *  links); refused where the platform opens none. */
export const browseOf =
  (platform: Pick<Platform, 'links'>) =>
  (url: string): Promise<void> =>
    platform.links === null ? Promise.reject(new Error('no browser')) : platform.links.open(url)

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
  platform.followTitle?.()
  if (platform.computerFiles !== null) setComputerFiles(platform.computerFiles)
  setFileSaver(platform.saveFile)
  setDevicePages(platform.pages)
  setDeviceLoopback(platform.loopback)
  setMediaStream(platform.loopback === null ? null : mediaServer(platform.loopback))
  return {
    cues: (store) => (haptics === null ? () => undefined : watchCues(store)),
  }
}
