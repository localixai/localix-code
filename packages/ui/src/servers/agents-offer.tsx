/**
 * The phone's own way of adding agents, in the agents panel after those on the machine
 * (`Slots.agentsOffer`): when the connected server is this phone's, the agents its own setup
 * installs that it does not have yet, each with its size, installed by the same steps as a new
 * server, whose line shows here while they run. Elsewhere it shows nothing.
 */
import type { PhoneServer, PhoneServers } from '@localix-code/contracts'
import { PHONE_AGENTS } from '@localix-code/contracts'
import { useSyncExternalStore } from 'react'

import { InstallLine } from './install-line.tsx'
import { ServerNew } from './server-new.tsx'
import type { AgentMarks } from './server-new.tsx'
import { STEPS_SHOWN } from './server-words.ts'

export function PhoneAgentsOffer(props: {
  readonly servers: PhoneServers
  readonly id: string
  readonly marks: AgentMarks
}) {
  const { servers, id, marks } = props
  const state = useSyncExternalStore(servers.subscribe, servers.snapshot)
  const server = state.servers.find((each) => each.id === id)
  return server ? <Offer servers={servers} server={server} marks={marks} /> : null
}

function Offer({
  servers,
  server,
  marks,
}: {
  readonly servers: PhoneServers
  readonly server: PhoneServer
  readonly marks: AgentMarks
}) {
  if (server.job !== null && STEPS_SHOWN[server.phase]) {
    return (
      <section className="lx-server-offer">
        <h2 className="lx-agents-head">Adding to this phone</h2>
        <InstallLine job={server.job} failed={server.phase === 'failed'} />
      </section>
    )
  }
  const missing = PHONE_AGENTS.filter((agent) => !server.agents.includes(agent))
  if (missing.length === 0) return null
  return (
    <section className="lx-server-offer">
      <h2 className="lx-agents-head">Add to this phone</h2>
      <ServerNew
        servers={servers}
        only={missing}
        marks={marks}
        base={false}
        act="Install"
        done={(agents) => servers.addAgents(server.id, agents)}
      />
    </section>
  )
}
