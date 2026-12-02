/**
 * The subagents of an open session, shared by the transcript (their cards, the layer that opens
 * one) and the dock (the strip that lists those at work): every subagent by id, the session's
 * items they read their steps from, and which one is opened.
 */
import type { Item, SubagentView } from '@localix-code/contracts'
import type { ReactNode } from 'react'
import { createContext, useCallback, useContext, useMemo, useState } from 'react'

export interface Subagents {
  readonly all: readonly SubagentView[]
  readonly byId: ReadonlyMap<string, SubagentView>
  readonly items: readonly Item[]
  /** The subagent whose steps the layer shows; null when none. */
  readonly shown: string | null
  readonly open: (id: string) => void
  readonly close: () => void
}

const SubagentsContext = createContext<Subagents | null>(null)

const NONE: Subagents = {
  all: [],
  byId: new Map(),
  items: [],
  shown: null,
  open: () => undefined,
  close: () => undefined,
}

/** The session's subagents; none outside a session. */
export function useSubagents(): Subagents {
  return useContext(SubagentsContext) ?? NONE
}

export function SubagentsProvider(props: {
  readonly all: readonly SubagentView[]
  readonly items: readonly Item[]
  readonly children: ReactNode
}) {
  const { all, items, children } = props
  const [shown, setShown] = useState<string | null>(null)
  const close = useCallback(() => setShown(null), [])
  const value = useMemo<Subagents>(
    () => ({
      all,
      byId: new Map(all.map((one) => [one.id, one])),
      items,
      shown: shown !== null && all.some((one) => one.id === shown) ? shown : null,
      open: setShown,
      close,
    }),
    [all, items, shown, close],
  )
  return <SubagentsContext.Provider value={value}>{children}</SubagentsContext.Provider>
}
