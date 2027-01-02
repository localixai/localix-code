/**
 * The browser as a platform: the hand's touches are the shared ui's own (the browser's short
 * vibration where the phone has one), links open via the app's link menu, Back is the browser's,
 * `<meta name="theme-color">` follows Appearance, and app badges, hidden-tab titles, and opt-in
 * Web Notifications surface waiting notices cleanly on desktop and mobile web.
 */
import type { WaitingNotice } from '@localix-code/ui'
import { eventFired } from '@localix-code/ui'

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
const openNotices = new Map<string, Notification>()
let knownNoticeKeys = new Set<string>()

const mayNotify = (): boolean =>
  typeof Notification !== 'undefined' && Notification.permission === 'granted'

const canWebNotify = (): boolean =>
  typeof document !== 'undefined' && document.hidden && mayNotify()

function showWebNotice(notice: WaitingNotice): void {
  try {
    const shown = new Notification(notice.title, { body: notice.body, tag: notice.key })
    shown.addEventListener('click', () => {
      if (typeof window !== 'undefined') window.focus()
      shown.close()
      openNotices.delete(notice.key)
      eventFired(notice.key)
    })
    shown.addEventListener('close', () => {
      if (openNotices.get(notice.key) === shown) openNotices.delete(notice.key)
    })
    openNotices.set(notice.key, shown)
  } catch {
    // Some mobile browsers require a service worker to construct notifications; ignore quietly.
  }
}

function syncWebNotices(now: readonly WaitingNotice[]): void {
  const nextKeys = new Set(now.map((notice) => notice.key))
  for (const [key, handle] of openNotices) {
    if (!nextKeys.has(key)) {
      handle.close()
      openNotices.delete(key)
    }
  }
  if (canWebNotify()) {
    for (const notice of now) {
      if (!knownNoticeKeys.has(notice.key)) showWebNotice(notice)
    }
  }
  knownNoticeKeys = nextKeys
}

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
  syncWebNotices(now)
}

export const browserPlatform: Platform = {
  haptics: null,
  clipboard: null,
  links: {
    open: async (url) => {
      globalThis.open?.(url, '_blank', 'noopener,noreferrer')
    },
    copy: async (text) => {
      await navigator.clipboard?.writeText(text)
    },
    log: () => undefined,
    tabs: true,
  },
  backKey: null,
  ground: syncThemeColor,
  tellsHidden: () => mayNotify() && !matchMedia('(pointer: coarse)').matches,
  resume: watchResume,
  look: null,
  thisMachine: null,
  phone: null,
  servers: null,
  keeper: null,
  menuBar: null,
  anywhereKey: null,
  small: null,
  microphone: null,
  computerFiles: null,
  returns: null,
  kept: null,
  shared: null,
  recents: null,
  notices: { tell: browserNotices, answered: null, working: null },
  onDisk: null,
  updates: null,
  newWindow: (carry) => openBrowserWindow(carry),
  followTitle: null,
  pages: null,
  loopback: null,
  pageProbes: null,
  saveFile: null,
}
