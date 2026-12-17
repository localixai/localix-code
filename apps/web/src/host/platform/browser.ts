/**
 * The browser as a platform: the hand's touches are the shared ui's own (the browser's short
 * vibration where the phone has one), links open via the app's link menu, Back is the browser's,
 * `<meta name="theme-color">` follows Appearance, and app badges / hidden-tab titles surface
 * waiting notifications cleanly on desktop and mobile web.
 */
import type { WaitingNotice } from '@localix-code/ui'

import { openBrowserWindow } from '../window-place.ts'
import type { Platform } from './port.ts'
import { watchResume } from './tauri-ground.ts'

/** Keeps the browser chrome bar colour aligned with Appearance on mobile Safari & Chrome. */
function syncThemeColor(light: boolean): void {
  if (typeof document === 'undefined') return
  const narrow =
    typeof matchMedia === 'function' &&
    matchMedia('(max-width: 39.99rem), (pointer: coarse) and (max-width: 63.99rem)').matches
  const color = light ? '#f7f7f7' : narrow ? '#000000' : '#070707'
  let meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"][data-dynamic]')
  if (meta === null) {
    meta = document.createElement('meta')
    meta.name = 'theme-color'
    meta.dataset['dynamic'] = '1'
    document.head.append(meta)
  }
  meta.content = color
}

const UNREAD_MARK = '● '
let baseTitle = ''

function syncTabUnread(count: number): void {
  if (typeof document === 'undefined') return
  const current = document.title
  const clean = current.startsWith(UNREAD_MARK) ? current.slice(UNREAD_MARK.length) : current
  baseTitle = clean
  if (document.hidden && count > 0) document.title = `${UNREAD_MARK}${baseTitle}`
  else if (current.startsWith(UNREAD_MARK)) document.title = baseTitle
}

let lastUnread = 0
let visibilityWired = false

function browserNotices(now: readonly WaitingNotice[]): void {
  lastUnread = now.length
  const nav = typeof navigator !== 'undefined' ? navigator : null
  if (nav !== null && 'setAppBadge' in nav && typeof nav.setAppBadge === 'function') {
    const job = lastUnread > 0 ? nav.setAppBadge(lastUnread) : nav.clearAppBadge?.()
    void Promise.resolve(job).catch(() => undefined)
  }
  if (!visibilityWired && typeof document !== 'undefined') {
    visibilityWired = true
    document.addEventListener('visibilitychange', () => syncTabUnread(lastUnread))
  }
  syncTabUnread(lastUnread)
}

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
  ground: syncThemeColor,
  resume: watchResume,
  look: null,
  thisMachine: null,
  servers: null,
  keeper: null,
  menuBar: null,
  computerFiles: null,
  returns: null,
  kept: null,
  notices: browserNotices,
  onDisk: null,
  updates: null,
  newWindow: (carry) => openBrowserWindow(carry),
  followTitle: null,
  pages: null,
  pageProbes: null,
}
