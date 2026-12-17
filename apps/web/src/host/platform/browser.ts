/**
 * The browser as a platform: the hand's touches are the shared ui's own (the browser's short
 * vibration where the phone has one), links open tabs, Back is the browser's, and there is no
 * window around the page to tell anything.
 */
import { openBrowserWindow } from '../window-place.ts'
import type { Platform } from './port.ts'
import { watchResume } from './tauri-ground.ts'

export const browserPlatform: Platform = {
  haptics: null,
  links: {
    open: async (url) => {
      globalThis.open?.(url, '_blank', 'noopener,noreferrer')
    },
    copy: async (text) => {
      await navigator.clipboard?.writeText(text)
    },
    log: () => undefined,
  },
  backKey: null,
  ground: null,
  resume: watchResume,
  look: null,
  thisMachine: null,
  servers: null,
  keeper: null,
  menuBar: null,
  computerFiles: null,
  returns: null,
  kept: null,
  notices: null,
  onDisk: null,
  updates: null,
  newWindow: (carry) => openBrowserWindow(carry),
  followTitle: null,
  pages: null,
  pageProbes: null,
}
