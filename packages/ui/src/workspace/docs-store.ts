/**
 * Where a page keeps its work sessions' documents: in a store it gives (the browser's
 * `localStorage`), under one key, read once and written on each change. What was kept and no
 * longer reads (another version's, hand-edited) is left out, never a failure; a store that refuses
 * a write (full, private mode) leaves the documents for this visit only, told once to the log.
 */
import { useCallback, useSyncExternalStore } from 'react'

import { onResizeReleased, resizeHeld } from '../lib/held-resize.ts'
import type { Doc, WorkDocs } from './docs.ts'
import {
  closed,
  fronted,
  moved,
  NO_DOCS,
  opened,
  reopened,
  sessionsOf,
  withTerminals,
} from './docs.ts'

export interface Keeping {
  readonly getItem: (key: string) => string | null
  readonly setItem: (key: string, value: string) => void
}

export interface DocsStore {
  readonly subscribe: (listener: () => void) => () => void
  readonly get: (session: string) => WorkDocs
  /** Every session's documents: the pages kept live are the ones some session still has. */
  readonly every: () => readonly WorkDocs[]
  readonly change: (session: string, how: (now: WorkDocs) => WorkDocs) => void
  /** `how` applied to every session's documents: a file renamed follows in each. */
  readonly changeEvery: (how: (now: WorkDocs) => WorkDocs) => void
  /** Removes a session's persisted documents from memory and storage. */
  readonly remove: (session: string) => void
  /**
   * A terminal opened outside the page's own list (an agent's) is awaited: a listing asked
   * before it was opened does not close its tab; once a listing has shown it, it is like any other.
   */
  readonly expect: (terminal: string) => void
  /** The session's terminal tabs a listing (`live`) no longer has closed, the awaited ones kept. */
  readonly keepTerminals: (session: string, live: ReadonlySet<string>) => void
}

function readKept(keeping: Keeping, key: string): Readonly<Record<string, WorkDocs>> {
  const kept = keeping.getItem(key)
  if (kept === null) return {}
  try {
    return sessionsOf(JSON.parse(kept))
  } catch {
    // Not JSON: something else wrote the key. Starting over is all there is to do.
    return {}
  }
}

export function createDocsStore(
  keeping: Keeping,
  key: string,
  warn: (text: string) => void,
): DocsStore {
  let all = readKept(keeping, key)
  let everyCache: readonly WorkDocs[] = Object.values(all)
  let warned = false
  let dirty = false
  let stopRelease: (() => void) | null = null
  const awaited = new Set<string>()
  const listeners = new Set<() => void>()
  const flush = () => {
    stopRelease?.()
    stopRelease = null
    if (!dirty) return
    dirty = false
    try {
      keeping.setItem(key, JSON.stringify(all))
    } catch (error) {
      if (!warned)
        warn(`The open files and terminals are kept for this visit only: ${String(error)}`)
      warned = true
    }
  }
  const commit = (nextAll: Readonly<Record<string, WorkDocs>>) => {
    all = nextAll
    everyCache = Object.values(all)
    dirty = true
    if (!resizeHeld()) flush()
    else if (stopRelease === null) stopRelease = onResizeReleased(flush)
    for (const listener of listeners) listener()
  }
  const store: DocsStore = {
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    get: (session) => all[session] ?? NO_DOCS,
    every: () => everyCache,
    change: (session, how) => {
      const now = all[session] ?? NO_DOCS
      const next = how(now)
      if (next === now) return
      commit({ ...all, [session]: next })
    },
    changeEvery: (how) => {
      for (const session of Object.keys(all)) store.change(session, how)
    },
    remove: (session) => {
      if (!(session in all)) return
      const { [session]: _, ...rest } = all
      commit(rest)
    },
    expect: (terminal) => void awaited.add(terminal),
    keepTerminals: (session, live) => {
      for (const id of live) awaited.delete(id)
      store.change(session, (now) => withTerminals(now, new Set([...live, ...awaited])))
    },
  }
  return store
}

/** One session's documents, and the ways to change them. */
export function useWorkDocs(store: DocsStore, session: string) {
  const docs = useSyncExternalStore(store.subscribe, () => store.get(session))
  const change = useCallback(
    (how: (now: WorkDocs) => WorkDocs) => store.change(session, how),
    [store, session],
  )
  return {
    session,
    docs,
    change,
    changeIn: store.change,
    open: useCallback((doc: Doc) => change((now) => opened(now, doc)), [change]),
    close: useCallback((key: string) => change((now) => closed(now, key)), [change]),
    reopen: useCallback(() => change(reopened), [change]),
    show: useCallback((key: string) => change((now) => fronted(now, key)), [change]),
    move: useCallback(
      (key: string, before: string | null) => change((now) => moved(now, key, before)),
      [change],
    ),
    keepTerminals: useCallback(
      (live: ReadonlySet<string>) => store.keepTerminals(session, live),
      [store, session],
    ),
  }
}
