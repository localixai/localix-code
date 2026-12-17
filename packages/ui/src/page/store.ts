/**
 * The page's state and its side of the bridge, apart from where messages come from: the view
 * state (kept by the same reducer as the host's), the route, composer drafts, and the signals the
 * ui listens to. The host's messages are applied as they come, and the page is told at most once
 * a frame, so a fast stream of `item.append` costs one render per frame; a window that draws no
 * frame (hidden, or behind other windows) is told all the same (`nextFrame`), since not every
 * listener draws: the system's notices, the window's title and the Mac's engine following the
 * app's account hear the store with the window behind. `main.tsx` connects it to the editor; the
 * dev page connects it to a fake host.
 */
import type { HostMessage, Intent, Route, ViewState } from '@localix-code/contracts'
import type { AskedScreen, Draft, UiHost } from '../host.tsx'
import { EMPTY_DRAFT } from '../host.tsx'
import { applyAll, EMPTY_STATE } from '@localix-code/view'

import { nextFrame } from '../lib/next-frame.ts'
import { createLinkCache } from './links.ts'
import { createSignals } from './signals.ts'

/** What the page keeps across a reload of the webview. */
export interface Saved {
  readonly route: Route
  readonly drafts: Readonly<Record<string, Draft>>
}

interface Snapshot {
  readonly view: ViewState
  readonly route: Route
  readonly asked: AskedScreen | null
}

export interface PageStore {
  readonly host: UiHost
  readonly subscribe: (listener: () => void) => () => void
  readonly snapshot: () => Snapshot
  readonly receive: (message: HostMessage) => void
}

export interface StoreOptions {
  readonly post: (intent: Intent) => void
  readonly saved: Saved | null
  readonly save: (saved: Saved) => void
}

/** How long drafts wait after the last keystroke before they are saved. */
const SAVE_DELAY = 300
/** Maximum number of non-empty session drafts retained in memory and persisted storage. */
const MAX_DRAFTS = 25

function updateDrafts(
  drafts: Record<string, Draft>,
  key: string,
  draft: Draft,
): Record<string, Draft> {
  const next: Record<string, Draft> = { ...drafts }
  delete next[key]
  if (draft.text !== '' || draft.parts.length > 0) next[key] = draft
  const keys = Object.keys(next)
  if (keys.length <= MAX_DRAFTS) return next
  const trimmed: Record<string, Draft> = {}
  for (const id of keys.slice(-MAX_DRAFTS)) {
    const value = next[id]
    if (value !== undefined) trimmed[id] = value
  }
  return trimmed
}

type Receivers = {
  readonly [K in HostMessage['type']]: (message: Extract<HostMessage, { type: K }>) => void
}

export function createPageStore({ post, saved, save }: StoreOptions): PageStore {
  let snap: Snapshot = { view: EMPTY_STATE, route: saved?.route ?? { kind: 'home' }, asked: null }
  let drafts: Record<string, Draft> = { ...saved?.drafts }
  const listeners = new Set<() => void>()
  const signals = createSignals()
  let due = false
  let saving: ReturnType<typeof setTimeout> | undefined
  const links = createLinkCache(post)

  const notify = () => {
    if (due) return
    due = true
    nextFrame(() => {
      due = false
      for (const listener of listeners) listener()
    })
  }
  const persist = () => save({ route: snap.route, drafts })
  const signal = signals.send
  const setRoute = (route: Route) => {
    snap = { ...snap, route }
    persist()
    notify()
  }

  const receivers: Receivers = {
    ops: (message) => {
      snap = { ...snap, view: applyAll(snap.view, message.ops) }
      notify()
    },
    route: (message) => setRoute(message.route),
    mentions: (message) => signal(message),
    insert: (message) => signal(message),
    focus: (message) => signal(message),
    editor: (message) => signal(message),
    sight: (message) => signal(message),
    tips: (message) => signal(message),
    said: (message) => signal(message),
    icons: (message) => signal(message),
    launch: (message) => signal(message),
    picked: (message) => signal(message),
    show: (message) => {
      snap = { ...snap, asked: { screen: message.screen, n: (snap.asked?.n ?? 0) + 1 } }
      notify()
    },
    setup: (message) => signal(message),
    links: (message) => {
      links.receive(message)
      signal(message)
    },
  }

  const host: UiHost = {
    post,
    navigate: (route) => {
      setRoute(route)
      post({ type: 'route', route })
    },
    readDraft: (key) => drafts[key] ?? EMPTY_DRAFT,
    writeDraft: (key, draft) => {
      drafts = updateDrafts(drafts, key, draft)
      clearTimeout(saving)
      saving = setTimeout(persist, SAVE_DELAY)
    },
    listen: signals.listen,
    signal,
    links: { read: links.read, subscribe: links.subscribe },
  }

  return {
    host,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    snapshot: () => snap,
    receive: (message) => {
      const receive = receivers[message.type] as (message: HostMessage) => void
      receive(message)
    },
  }
}
