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
import type { AskedScreen, Draft, Signal, UiHost } from '../host.tsx'
import { applyAll, EMPTY_STATE } from '@localix-code/view'

import { nextFrame } from '../lib/next-frame.ts'
import { NEW_CHAT_DRAFT } from '../workspace/new-work.ts'
import { chatOf } from '../workspace/route.ts'
import { createDrafts } from './drafts.ts'
import { createLinkCache } from './links.ts'
import { createPicked } from './picked.ts'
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
  /** Flushes pending draft saves and rebinds persistence to another project's storage keys. */
  readonly rebindSaved?: (next: {
    readonly drafts: Readonly<Record<string, Draft>>
    readonly save: (saved: Saved) => void
  }) => void
}

export interface StoreOptions {
  readonly post: (intent: Intent) => void
  readonly saved: Saved | null
  readonly save: (saved: Saved) => void
}

type Receivers = {
  readonly [K in HostMessage['type']]: (message: Extract<HostMessage, { type: K }>) => void
}

function makeReceivers(at: {
  readonly read: () => Snapshot
  readonly write: (next: Snapshot) => void
  readonly setRoute: (route: Route) => void
  readonly notify: () => void
  readonly signal: ReturnType<typeof createSignals>['send']
  readonly links: ReturnType<typeof createLinkCache>
}): Receivers {
  const { read, write, setRoute, notify, signal, links } = at
  return {
    ops: (message) => {
      const snap = read()
      const view = applyAll(snap.view, message.ops)
      if (view === snap.view) return
      write({ ...snap, view })
      notify()
    },
    route: (message) => setRoute(message.route),
    mentions: signal,
    insert: signal,
    focus: signal,
    editor: signal,
    sight: signal,
    tips: signal,
    attaching: signal,
    said: signal,
    icons: signal,
    launch: signal,
    picked: signal,
    show: (message) => {
      const snap = read()
      write({ ...snap, asked: { screen: message.screen, n: (snap.asked?.n ?? 0) + 1 } })
      notify()
    },
    setup: signal,
    links: (message) => {
      links.receive(message)
      signal(message)
    },
  }
}

/** Keeps `one` in `set` until the returned call. */
function add<T>(set: Set<T>, one: T): () => void {
  set.add(one)
  return () => set.delete(one)
}

/** Two endings as one. */
const both = (one: () => void, other: () => void) => () => {
  one()
  other()
}

export function createPageStore({ post, saved, save }: StoreOptions): PageStore {
  let snap: Snapshot = { view: EMPTY_STATE, route: saved?.route ?? { kind: 'home' }, asked: null }
  let currentSave = save
  const listeners = new Set<() => void>()
  const signals = createSignals()
  let due = false
  const links = createLinkCache(post)

  const notify = () => {
    if (due) return
    due = true
    nextFrame(() => {
      due = false
      for (const listener of listeners) listener()
    })
  }
  const persist = () => currentSave({ route: snap.route, drafts: drafts.all() })
  const drafts = createDrafts(saved?.drafts ?? {}, persist)
  const picked = createPicked()
  const chatNow = () => chatOf(snap.route) ?? NEW_CHAT_DRAFT
  const insert = (asked: Extract<Signal, { type: 'insert' }>) => {
    const into = asked.into ?? picked.chatOf(asked.attached) ?? chatNow()
    drafts.insert(into, asked.parts, () => signals.send({ ...asked, into }))
  }
  const signal = (sent: Signal) => {
    if ('parts' in sent) insert(sent)
    else if ('files' in sent) signals.send(picked.place(sent, chatNow()))
    else signals.send(sent)
  }
  const setRoute = (route: Route) => {
    snap = { ...snap, route }
    persist()
    notify()
  }
  const receivers = makeReceivers({
    read: () => snap,
    write: (next) => {
      snap = next
    },
    setRoute,
    notify,
    signal,
    links,
  })

  const host: UiHost = {
    post,
    navigate: (route) => {
      setRoute(route)
      post({ type: 'route', route })
    },
    readDraft: drafts.read,
    writeDraft: drafts.write,
    draftKey: chatNow,
    followDrafts: (heard) => both(drafts.follow(heard), add(listeners, heard)),
    listen: signals.listen,
    signal,
    links: { read: links.read, subscribe: links.subscribe },
  }

  return {
    host,
    subscribe: (listener) => add(listeners, listener),
    snapshot: () => snap,
    receive: (message) => {
      const receive = receivers[message.type] as (message: HostMessage) => void
      receive(message)
    },
    rebindSaved: (next) => {
      drafts.flush()
      currentSave = next.save
      drafts.replace(next.drafts)
      notify()
    },
  }
}
