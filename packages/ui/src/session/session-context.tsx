/**
 * What every row of an open session needs and would otherwise be passed down by hand: the
 * session's id and folder, the tool calls a permission waits on, whether a turn runs, thoughts'
 * default, and the host's `post`. One value per session render, memoised by the screen.
 */
import type { HarnessId, Intent, ItemId, SessionId } from '@localix-code/contracts'
import { createContext, useContext } from 'react'

export interface SessionScope {
  readonly id: SessionId
  readonly cwd: string | null
  /** Tool calls a permission question waits on. */
  readonly asked: ReadonlySet<ItemId>
  readonly busy: boolean
  readonly showThoughts: boolean
  readonly post: (intent: Intent) => void
  /** The session's agent, when known: what a "sign in" notice signs in. */
  readonly harness?: HarnessId
}

const ScopeContext = createContext<SessionScope | null>(null)

export const SessionScopeProvider = ScopeContext.Provider

export function useSessionScope(): SessionScope {
  const scope = useContext(ScopeContext)
  if (!scope) throw new Error('useSessionScope: a row was drawn outside a session')
  return scope
}

/** The scope when drawn inside a session, else null: Markdown drawn elsewhere links nothing. */
export function useMaybeSessionScope(): SessionScope | null {
  return useContext(ScopeContext)
}
