/**
 * The rows of Choose an Agent: the first agents of the computer's registry, in the order it offers
 * them, then any agent on the computer the registry does not know (one added by its command), each
 * with what it lacks before it can take a message. Before the registry is read, or with no network,
 * the agents on the computer alone. Pure.
 */
import type { AgentsView, HarnessId, HarnessView, RegistryAgentView } from '@localix-code/contracts'
import { harnessRuns } from '@localix-code/contracts'

/** How many of the registry's agents are shown before All Agents. */
export const SHOWN_FIRST = 6

export interface FirstRow {
  readonly id: HarnessId
  readonly name: string
  readonly about: string | null
  readonly icon: string | null
  /** `itself`: it is not on the computer; `program`: a program it runs is not; `account`: it is
   *  signed out. */
  readonly lacks: 'itself' | 'program' | 'account'
}

const ofHarness = (harness: HarnessView, listed?: RegistryAgentView): FirstRow => ({
  id: harness.id,
  name: harness.name,
  about: listed?.description ?? null,
  icon: harness.icon ?? listed?.icon ?? null,
  lacks: harnessRuns(harness) ? 'account' : 'program',
})

const ofListed = ({ id, name, description, icon }: RegistryAgentView): FirstRow => ({
  id,
  name,
  about: description,
  icon,
  lacks: 'itself',
})

export function firstRows(
  agents: Pick<AgentsView, 'available'>,
  harnesses: readonly HarnessView[],
): readonly FirstRow[] {
  const here = (agent: RegistryAgentView) => harnesses.find((each) => each.id === agent.id)
  const first = agents.available
    .filter((agent) => agent.unavailable === null || here(agent) !== undefined)
    .slice(0, SHOWN_FIRST)
  const rows = first.map((agent) => {
    const harness = here(agent)
    return harness === undefined ? ofListed(agent) : ofHarness(harness, agent)
  })
  const others = harnesses.filter((each) => !first.some((agent) => agent.id === each.id))
  return [...rows, ...others.map((each) => ofHarness(each))]
}

/** The row lit before a person touches any: an agent that is here and lacks its account alone, as
 *  one of a start left at its last step does, else the first of the list. */
export const offeredFirst = (rows: readonly FirstRow[]): FirstRow | undefined =>
  rows.find((row) => row.lacks === 'account') ?? rows[0]
