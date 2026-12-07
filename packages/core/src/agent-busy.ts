/**
 * What may be done to agents at once. Each agent does one thing at a time (`AgentsView.busy`, by
 * id). The daemon installs and removes one agent at a time, so a second install or removal is not
 * sent while one runs (the daemon would queue it unseen). A sign-in runs beside them, but only one
 * sign-in at a time: a question tied to a request names no agent on the wire (`asks.ts`), so the
 * core can only tell whose it is while one runs. A new sign-in takes the place of the one before,
 * which the person left (a browser page closed); it is cancelled first.
 */
import type { AgentAction, AgentsView, HarnessId } from '@localix-code/contracts'
import { harnessId } from '@localix-code/contracts'

/** The two kinds of change that may overlap: an install or removal, and an account's sign-in. */
type Lane = 'install' | 'account'

const LANE: { readonly [A in AgentAction]: Lane } = {
  add: 'install',
  remove: 'install',
  signin: 'account',
  signout: 'account',
}

/** Which change asks the person something on the way (a link, a key). */
export const SIGNS_IN: { readonly [A in AgentAction]: boolean } = {
  add: false,
  remove: false,
  signin: true,
  signout: false,
}

type Busy = AgentsView['busy']

/** Each agent busy now, with what it does. */
function running(busy: Busy): readonly (readonly [HarnessId, AgentAction])[] {
  return Object.entries(busy).flatMap(([key, action]) => {
    const id = harnessId(key)
    return id && action ? [[id, action] as const] : []
  })
}

/**
 * What stands before `action` on `id`: why it must wait (its own change, or another install), or
 * the agent whose sign-in it takes the place of; both null when it may start now.
 */
export interface Blocked {
  readonly waits: string | null
  readonly replaces: HarnessId | null
}

export function blocked(busy: Busy, id: HarnessId, action: AgentAction): Blocked {
  const own = busy[id]
  if (own) return { waits: `${own} ${id} runs`, replaces: null }
  const others = running(busy)
  const install = others.find(([, doing]) => LANE[doing] === 'install')
  if (LANE[action] === 'install' && install) {
    return { waits: `${install[1]} ${install[0]} runs`, replaces: null }
  }
  return { waits: null, replaces: SIGNS_IN[action] ? signingIn(busy) : null }
}

/** The agent signing in now, if one is. */
export function signingIn(busy: Busy): HarnessId | null {
  return running(busy).find(([, doing]) => SIGNS_IN[doing])?.[0] ?? null
}

export function withBusy(busy: Busy, id: HarnessId, action: AgentAction): Busy {
  return { ...busy, [id]: action }
}

export function withoutBusy(busy: Busy, id: HarnessId): Busy {
  const { [id]: _done, ...rest } = busy
  return rest
}
