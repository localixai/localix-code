/**
 * The page's flags (the welcome seen, every folder listed, a hint dismissed): kept by localixd for
 * every client of it (`ViewState.flags`, `page.<name>` in its settings), so a mark made in one
 * client holds in each. Until the daemon has answered no flag is known: a flag reads off, and
 * `known` says so, so what waits on a flag (the welcome) waits for the answer.
 */
import type { PageFlags } from '@localix-code/contracts'
import type { ReactNode } from 'react'
import { createContext, useContext } from 'react'

import { useHost } from './host.tsx'

const FlagsContext = createContext<PageFlags | null>(null)

export function FlagsProvider(props: {
  readonly value: PageFlags | null
  readonly children: ReactNode
}) {
  return <FlagsContext.Provider value={props.value}>{props.children}</FlagsContext.Provider>
}

export interface PageFlag {
  readonly on: boolean
  /** Whether localixd has answered: before it, `on` is only the default. */
  readonly known: boolean
  readonly set: (on: boolean) => void
}

/** One flag by name (`a-z`, `0-9` and `-` in dotted parts), and how to change it. */
export function usePageFlag(name: string): PageFlag {
  const flags = useContext(FlagsContext)
  const host = useHost()
  return {
    on: flags?.[name] === true,
    known: flags !== null,
    set: (on) => host.post({ type: 'flag', name, on }),
  }
}
