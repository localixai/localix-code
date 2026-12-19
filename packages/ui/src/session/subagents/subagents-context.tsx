/**
 * The subagents of an open session, shared by the transcript (their cards, the layer that opens
 * one) and the dock (the strip that lists those at work): every subagent by id, the session's
 * items they read their steps from, and which one is opened.
 */
import type { Item, SubagentView } from '@localix-code/contracts'
import type { ReactNode } from 'react'
import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from 'react'

import { LruMap } from '../../lib/lru.ts'

/** Remembers which subagent detail layer was open per session across switches (bounded LRU). */
const shownBySession = new LruMap<string, string>(30)

export interface Subagents {
  readonly all: readonly SubagentView[]
  readonly byId: ReadonlyMap<string, SubagentView>
  /** The subagent whose steps the layer shows; null when none. */
  readonly shown: string | null
  readonly open: (id: string) => void
  readonly close: () => void
}

const SubagentsContext = createContext<Subagents | null>(null)

const NONE: Subagents = {
  all: [],
  byId: new Map(),
  shown: null,
  open: () => undefined,
  close: () => undefined,
}

/** The session's subagents; none outside a session. */
export function useSubagents(): Subagents {
  return useContext(SubagentsContext) ?? NONE
}

/**
 * The session's items, for the few that follow a subagent's steps. They change with every
 * streamed word, so they are not in the context the transcript's rows read: a context whose value
 * changes makes React walk everything under it, and the transcript is all of the session. The
 * provider holds one store for its life; a reader subscribes to it.
 */
interface ItemsStore {
  current: readonly Item[]
  readonly listeners: Set<() => void>
  readonly subscribe: (listener: () => void) => () => void
  readonly get: () => readonly Item[]
}

function itemsStore(items: readonly Item[]): ItemsStore {
  const store: ItemsStore = {
    current: items,
    listeners: new Set(),
    subscribe: (listener) => {
      store.listeners.add(listener)
      return () => store.listeners.delete(listener)
    },
    get: () => store.current,
  }
  return store
}

const NO_ITEMS: readonly Item[] = []
const ItemsContext = createContext<ItemsStore | null>(null)
const unsubscribed = () => () => undefined
const noItems = () => NO_ITEMS

/** The session's items, the subagents' steps among them; redraws its reader on every change. */
export function useSubagentItems(): readonly Item[] {
  const store = useContext(ItemsContext)
  return useSyncExternalStore(store?.subscribe ?? unsubscribed, store?.get ?? noItems)
}

export function SubagentsProvider(props: {
  readonly session?: string
  readonly all: readonly SubagentView[]
  readonly items: readonly Item[]
  readonly children: ReactNode
}) {
  const { session, all, items, children } = props
  const [shown, setShown] = useState<string | null>(() =>
    session ? (shownBySession.get(session) ?? null) : null,
  )
  const open = useCallback(
    (id: string) => {
      if (session) shownBySession.set(session, id)
      setShown(id)
    },
    [session],
  )
  const close = useCallback(() => {
    if (session) shownBySession.delete(session)
    setShown(null)
  }, [session])
  const [store] = useState(() => itemsStore(items))
  // Readers drawn in this pass read the new items; the ones that were not are told after it.
  store.current = items
  useLayoutEffect(() => {
    if (all.length === 0) return
    for (const listener of store.listeners) listener()
  }, [store, items, all.length])
  const value = useMemo<Subagents>(
    () => ({
      all,
      byId: new Map(all.map((one) => [one.id, one])),
      shown: shown !== null && all.some((one) => one.id === shown) ? shown : null,
      open,
      close,
    }),
    [all, shown, open, close],
  )
  return (
    <SubagentsContext.Provider value={value}>
      <ItemsContext.Provider value={store}>{children}</ItemsContext.Provider>
    </SubagentsContext.Provider>
  )
}
