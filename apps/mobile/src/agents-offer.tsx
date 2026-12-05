/**
 * The phone's own way of adding agents, in the agents panel after those on the machine
 * (`Slots.agentsOffer`): when the connected server is this phone's, the agents its own setup
 * installs that it does not have yet, each with its size, installed by the same steps as a new
 * server, whose progress shows here while they run. Elsewhere it shows nothing: the panel's
 * registry and its form are the way on another machine.
 */
import { useSyncExternalStore } from 'react'

import type { Connection } from './connections.ts'
import type { Local } from './local.ts'
import { LocalNew } from './local-new.tsx'
import { STEPS_SHOWN } from './local-status.ts'
import { InstallSteps } from './local-steps.tsx'
import type { LocalServer } from './local-wire.ts'
import { AGENTS } from './local-wire.ts'

const NO_LOCAL = () => () => undefined

export function AgentsOffer({
  local,
  current,
}: {
  readonly local: Local | null
  readonly current: Connection
}) {
  const state = useSyncExternalStore(local?.subscribe ?? NO_LOCAL, () => local?.snapshot())
  const server = state?.servers.find((each) => each.id === current.local)
  if (local === null || !server) return null
  return <PhoneAgents local={local} server={server} />
}

/** The agents this phone's server lacks, or the install that adds them. */
function PhoneAgents({ local, server }: { readonly local: Local; readonly server: LocalServer }) {
  if (server.job !== null && STEPS_SHOWN[server.phase]) {
    return (
      <section className="flex flex-col gap-3">
        <h2 className="lx-agents-head">Adding to this phone</h2>
        <InstallSteps job={server.job} failed={server.phase === 'failed'} />
      </section>
    )
  }
  const missing = AGENTS.filter((agent) => !server.agents.includes(agent))
  if (missing.length === 0) return null
  return (
    <section className="flex flex-col gap-3">
      <h2 className="lx-agents-head">Add to this phone</h2>
      <LocalNew
        local={local}
        only={missing}
        base={false}
        act="Install"
        done={(agents) => local.addAgents(server.id, agents)}
      />
    </section>
  )
}
