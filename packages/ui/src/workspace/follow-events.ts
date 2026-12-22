/**
 * What waits for the person, told to a host that says it outside the window (the system's
 * notices on macOS and Android, the Dock's count, and browser tab/system notices): urgent Event
 * Center events plus completed replies from `NotificationTracker`, told again whenever that list
 * changes and only then. Tracks window focus and visibility so pending reply notices auto-retract
 * as soon as the person looks back at that chat. A host that draws answers on its notices tells
 * each one pressed, which is done as the chat itself would do it (`notice-answers.ts`); a chat that
 * asks while the person is away is opened then, so its notice says the question and not only that
 * there is one.
 */
import { sessionId } from '@localix-code/contracts'

import type { PageStore } from '../page/store.ts'
import { showToast } from '../toast/store.ts'
import { eventFired } from './event-center.tsx'
import type { NoticePress } from './notice-answers.ts'
import { answerNotice } from './notice-answers.ts'
import type { WaitingNotice } from './notification-policy.ts'
import { NotificationTracker } from './notification-policy.ts'
import { chatOf } from './route.ts'
import type { WorkNow } from './work-notice.ts'
import { workNow } from './work-notice.ts'

export type { WaitingNotice }

/** How a host says what waits outside the window, and hears what the person answered there. */
export interface NoticeTeller {
  readonly tell: (now: readonly WaitingNotice[]) => void
  /** Hears each answer given on a notice, until stopped; null where notices only lead back. */
  readonly answered: ((heard: (press: NoticePress) => void) => () => void) | null
  /** Says what the agents do now while the person is away (a phone); null where nothing does. */
  readonly working: ((work: WorkNow | null) => void) | null
}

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

/** Opens each chat that asks and is not held by the page, once for as long as it asks. */
function askedChats(store: PageStore) {
  let opened = new Set<string>()
  return (now: readonly WaitingNotice[]) => {
    const waiting = new Set<string>()
    for (const { key } of now) {
      const id = sessionId(askSessionOf(key) ?? '')
      if (id === null) continue
      waiting.add(id)
      if (opened.has(id) || store.snapshot().view.open[id]) continue
      store.host.post({ type: 'session.open', id })
    }
    opened = waiting
  }
}

/** What a notice says: told again when any of it changes, its question's words included. */
const saidBy = (notice: WaitingNotice): string =>
  [notice.key, notice.body, notice.answers?.join() ?? '', notice.ask ?? ''].join('\t')

/** Tells `teller` what waits for the person now, and again at each change; returns the stop. */
export function followEvents(
  store: PageStore,
  teller: NoticeTeller,
  options?: FollowEventsOptions,
): () => void {
  const tracker = new NotificationTracker(options?.now)
  const isFocused = options?.isFocused ?? readBrowserFocus
  const watchFocus = options?.watchFocus ?? watchBrowserFocus
  let told: string | null = null
  let worked = 'null'
  let initialized = false
  let seenAsks = new Set<string>()
  const openAsked = askedChats(store)
  // After what waits: the end of the work lets the phone sleep, with the reply already told.
  const tellWork = (work: WorkNow | null) => {
    const next = JSON.stringify(work)
    if (teller.working === null || next === worked) return
    worked = next
    teller.working(work)
  }
  const tell = () => {
    const { view, route } = store.snapshot()
    const activeSession = chatOf(route)
    const focused = isFocused()
    const now = tracker.update({
      view,
      activeSession,
      focused,
      answers: teller.answered !== null,
    })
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
    const said = now.map(saidBy).join('\n')
    if (said !== told) {
      told = said
      teller.tell(now)
    }
    tellWork(workNow(view))
    // Last: the host may answer at once, and this is then told anew.
    if (teller.answered !== null && !focused) openAsked(now)
  }
  const again = () => {
    told = null
    tell()
  }
  // Heard before the first is told: an answer that opened the app waits in the shell until then.
  const stopAnswers = teller.answered?.((press) =>
    answerNotice(store, press, { unanswered: again }),
  )
  tell()
  const stopStore = store.subscribe(tell)
  const stopFocus = watchFocus(tell)
  return () => {
    stopAnswers?.()
    stopStore()
    stopFocus()
    tellWork(null)
  }
}
