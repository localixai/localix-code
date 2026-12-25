/**
 * Whether a computer still needs its first agent, the last fact of a start before its project
 * (TERM-182): one that answers, with no chat on it yet, where this device may add agents and sign
 * them in, the person did not put the question off (`page.first-agent`), and no agent there can
 * take a message. Read from the view model alone, each time: there is no kept step to go wrong, a
 * start left in the middle is found where it was, and one who has an agent is asked nothing.
 */
import type { HarnessId, HarnessView, ViewState } from '@localix-code/contracts'
import { harnessRuns } from '@localix-code/contracts'

import { rightsOf } from '../home/harness-acts.tsx'

/** The flag Not Now sets, kept by the computer for every client of it. */
export const FIRST_AGENT_FLAG = 'first-agent.later'

/** `none`: there is one, or it is not this device's to ask. `unsure`: an answer is on its way.
 *  `choose`: there is none. */
export type AgentNeed = 'none' | 'unsure' | 'choose'

/** What the need is read from. */
export type NeedFacts = Pick<ViewState, 'connection' | 'agents' | 'sessions' | 'listing' | 'flags'>

/** How an agent stands for a first message: it takes one, it does not, or it has not said yet. One
 *  that cannot say whether it is signed in is taken at its word once it is spoken to. */
export function standing(
  harness: HarnessView,
  { agents }: Pick<NeedFacts, 'agents'>,
): 'ready' | 'not' | 'asked' {
  if (!harnessRuns(harness)) return 'not'
  const said = agents.signedIn[harness.id] ?? 'unknown'
  if (said === 'unauthenticated') return 'not'
  return said !== 'unknown' || agents.cannotSay.includes(harness.id) ? 'ready' : 'asked'
}

/** The first agent here that takes a message; null for none. */
export const readyAgent = (facts: NeedFacts): HarnessId | null =>
  facts.connection.harnesses.find((each) => standing(each, facts) === 'ready')?.id ?? null

export function agentNeed(facts: NeedFacts): AgentNeed {
  const { connection, sessions, listing, flags } = facts
  const may = rightsOf(connection.denied)
  if (connection.phase !== 'ready' || !may.login || !may.manage) return 'none'
  if (sessions.length > 0 || flags?.[FIRST_AGENT_FLAG] === true) return 'none'
  if (readyAgent(facts) !== null) return 'none'
  const asked = connection.harnesses.some((each) => standing(each, facts) === 'asked')
  if (asked || listing !== 'complete') return 'unsure'
  // A computer that never says its flags could not keep Not Now: it is not asked at all.
  return flags === null ? 'none' : 'choose'
}
