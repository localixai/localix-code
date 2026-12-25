/**
 * Where a person stands on the way to an agent that answers (TERM-182): choosing one, waiting while
 * it comes (and, on a phone, the computer it will work on), giving it what it lacks, signing in to
 * it, and ready. Read from what is true each time, so an app closed in the middle comes back to the
 * same place, and the one wait stands for all that has to come. Pure.
 */
import type {
  AgentsView,
  HarnessId,
  HarnessView,
  PhoneServer,
  ViewState,
} from '@localix-code/contracts'
import { busyWith, harnessRuns, installRunning } from '@localix-code/contracts'

import { putsIn } from '../home/agent-install.tsx'
import { standing } from './agent-need.ts'
import type { StartPart } from './start-parts.ts'
import { agentPart, serverParts, shareOf } from './start-parts.ts'

/** The computer a phone makes for itself, before it answers; null of it while none was begun. */
interface Ahead {
  readonly server: PhoneServer | null
}

export interface StartFacts {
  /** The agent chosen; null while none is. */
  readonly wanted: HarnessId | null
  readonly name: string
  /** The computer brings this agent with it: there is no install to wait for. */
  readonly carried: boolean
  /** The computer on its way; null where there is one already. */
  readonly ahead: Ahead | null
  /** What the computer says of itself; null before it can. */
  readonly view: Pick<ViewState, 'connection' | 'agents'> | null
}

interface Stop {
  readonly what: 'computer' | 'agent' | 'paused'
  readonly why: string
}

export interface Coming {
  readonly at: 'coming'
  readonly parts: readonly StartPart[]
  readonly share: number
  /** Why it stopped, and what stopped (`paused`: the person stopped the phone, nothing failed); null
   *  while it goes on. */
  readonly stopped: Stop | null
  /** All is here, and the agent has yet to say how it stands. */
  readonly answers: boolean
  /** The agent is not on the computer and nothing brings it: it is to be asked for. */
  readonly asks: boolean
}

export type StartAt =
  | { readonly at: 'choose' }
  | Coming
  | { readonly at: 'missing' | 'account' | 'ready'; readonly harness: HarnessView }

/** Why the computer's setup stands; null while it goes on. */
function halted(server: PhoneServer | null): Stop | null {
  if (server?.phase === 'failed')
    return { what: 'computer', why: server.why ?? 'Something failed.' }
  return server?.phase === 'stopped' ? { what: 'paused', why: 'What is done is kept.' } : null
}

/** What the computer says of its agents; null while it does not answer. */
const saidBy = (view: StartFacts['view']): AgentsView | null =>
  view !== null && view.connection.phase === 'ready' ? view.agents : null

/** Why the agent's install failed; null for none. */
const refusedBy = (agents: AgentsView | null, id: HarnessId): string | null =>
  agents?.failed?.id === id && agents.failed.action === 'add' ? agents.failed.message : null

/** Whether something is being done to it, or to another: one install runs at a time, so another's is
 *  waited out before this one is asked for. */
const busyIn = (agents: AgentsView, id: HarnessId): boolean =>
  busyWith(agents, id) !== null || installRunning(agents) !== null || putsIn(agents.preparing, id)

/** What stopped, the computer's own setup before the agent's. */
function stoppedAt(halt: Stop | null, refused: string | null): Stop | null {
  if (halt !== null) return halt
  return refused === null ? null : { what: 'agent', why: refused }
}

function coming(facts: StartFacts, id: HarnessId, here: boolean): Coming {
  const { ahead, name, carried } = facts
  const agents = saidBy(facts.view)
  const refused = refusedBy(agents, id)
  const own = carried ? [] : [agentPart({ name, here, failed: refused !== null, agents, id })]
  const parts = [...(ahead === null ? [] : serverParts(ahead.server)), ...own]
  return {
    at: 'coming',
    parts,
    share: shareOf(parts),
    stopped: stoppedAt(ahead === null ? null : halted(ahead.server), refused),
    answers: here,
    asks: agents !== null && !here && refused === null && !busyIn(agents, id),
  }
}

export function startAt(facts: StartFacts): StartAt {
  const { wanted, view } = facts
  if (wanted === null) return { at: 'choose' }
  const answers = view !== null && view.connection.phase === 'ready'
  const harness = answers ? view.connection.harnesses.find((each) => each.id === wanted) : undefined
  if (view === null || harness === undefined) return coming(facts, wanted, false)
  // Its adapter still goes in: it is listed, and cannot be spoken to yet.
  if (putsIn(view.agents.preparing, wanted)) return coming(facts, wanted, false)
  if (!harnessRuns(harness)) return { at: 'missing', harness }
  const stands = standing(harness, view)
  if (stands === 'asked') return coming(facts, wanted, true)
  return { at: stands === 'ready' ? 'ready' : 'account', harness }
}

/** What to draw as the facts move: an agent being asked how it stands, after its account was on the
 *  screen, leaves that screen as it was rather than going back to the wait for a moment. */
export function steady(last: StartAt | null, now: StartAt): StartAt {
  if (now.at !== 'coming' || last === null || !('harness' in last)) return now
  return now.stopped === null && now.answers ? last : now
}
