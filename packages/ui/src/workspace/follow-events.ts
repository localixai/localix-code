/**
 * What waits for the person, told to a host that says it outside the window (the system's
 * notices on macOS and Android, the Dock's count, and browser tab/system notices): urgent Event
 * Center events plus completed replies from `NotificationTracker`, told again whenever that list
 * changes and only then. Tracks window focus and visibility so pending reply notices auto-retract
 * as soon as the person looks back at that chat.
 */
import type { PageStore } from '../page/store.ts'
import { showToast } from '../toast/store.ts'
import { eventFired } from './event-center.tsx'
import type { WaitingNotice } from './notification-policy.ts'
import { NotificationTracker } from './notification-policy.ts'
import { chatOf } from './route.ts'

export type { WaitingNotice }

/** Optional clock and focus hooks so tests can drive `followEvents` deterministically. */
export interface FollowEventsOptions {
  readonly now?: () => number
  readonly isFocused?: () => boolean
  readonly watchFocus?: (changed: () => void) => () => void
}

function askSessionOf(key: string): string | null {
  return key.startsWith('chat:') && key.endsWith(':ask') ? key.slice(5, -4) : null
}

function readBrowserFocus(): boolean {
  if (typeof document === 'undefined') return false
  if (document.hidden) return false
  return typeof document.hasFocus === 'function' ? document.hasFocus() : true
}

function watchBrowserFocus(changed: () => void): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return () => undefined
  window.addEventListener('focus', changed)
  window.addEventListener('blur', changed)
  document.addEventListener('visibilitychange', changed)
  return () => {
    window.removeEventListener('focus', changed)
    window.removeEventListener('blur', changed)
    document.removeEventListener('visibilitychange', changed)
  }
}

/** Tells `heard` what waits for the person now, and again at each change; returns the stop. */
export function followEvents(
  store: PageStore,
  heard: (now: readonly WaitingNotice[]) => void,
  options?: FollowEventsOptions,
): () => void {
  const tracker = new NotificationTracker(options?.now)
  const isFocused = options?.isFocused ?? readBrowserFocus
  const watchFocus = options?.watchFocus ?? watchBrowserFocus
  let told: string | null = null
  let initialized = false
  let seenAsks = new Set<string>()
  const tell = () => {
    const { view, route } = store.snapshot()
    const activeSession = chatOf(route)
    const focused = isFocused()
    const now = tracker.update({ view, activeSession, focused })
    const askKeys = new Set(now.filter((n) => n.category === 'ask').map((n) => n.key))
    if (initialized && focused && view.settings.notifications !== 'off') {
      for (const notice of now) {
        if (notice.category !== 'ask' || seenAsks.has(notice.key)) continue
        const askedSession = askSessionOf(notice.key)
        if (askedSession !== null && askedSession === activeSession) continue
        showToast(notice.title, 'calm', {
          detail: notice.body,
          action: { label: 'View', run: () => eventFired(notice.key) },
        })
      }
    }
    initialized = true
    seenAsks = askKeys
    const keys = now.map((notice) => notice.key).join('\n')
    if (keys === told) return
    told = keys
    heard(now)
  }
  tell()
  const stopStore = store.subscribe(tell)
  const stopFocus = watchFocus(tell)
  return () => {
    stopStore()
    stopFocus()
  }
}
