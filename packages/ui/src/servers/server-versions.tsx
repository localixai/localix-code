/**
 * What a server of this phone holds and what is newer for it, in its sheet: when an update waits,
 * one row that names each layer's step (localixd 0.5.1 → 0.5.2) with Update, said first as
 * important when a layer is below the lowest safe version, and that it waits for the chat to
 * finish when a turn is running; then the versions it holds, and a localixd that was tried and
 * taken back with why. Updating shows as the install's line above, as a repair does.
 */
import type { PhoneAgent, PhoneAvailable, PhoneServer, PhoneServers } from '@localix-code/contracts'

import { Button } from '../controls/button.tsx'
import { FactRow, Group } from '../home/daemon-rows.tsx'
import { BUSY } from './server-words.ts'

/** The agents as a person names them; the host's words (the ui names no agent itself). */
export type AgentNames = { readonly [A in PhoneAgent]: string }

const LAYER: {
  readonly [L in PhoneAvailable['layer']]: (each: PhoneAvailable, names: AgentNames) => string
} = {
  system: () => 'System packages',
  node: () => 'Node.js',
  localixd: () => 'localixd',
  agent: (each, names) => (each.agent === null ? 'An agent' : names[each.agent]),
}

const step = (each: PhoneAvailable, names: AgentNames): string =>
  `${LAYER[each.layer](each, names)} ${each.from === null ? '' : `${each.from} → `}${each.to}`

/** The versions held, one line: what is not known is left out. */
function systemLine(server: PhoneServer): string {
  const { versions } = server
  const parts = [
    versions.ubuntu === null ? null : `Ubuntu ${versions.ubuntu}`,
    versions.node === null ? null : `Node.js ${versions.node}`,
  ].filter((part) => part !== null)
  return parts.length === 0 ? 'Not known yet' : parts.join(' · ')
}

function agentsLine(server: PhoneServer, names: AgentNames): string | null {
  const held = server.agents
    .map((agent) => {
      const version = server.versions.agents[agent]
      return version === undefined ? null : `${names[agent]} ${version}`
    })
    .filter((part) => part !== null)
  return held.length === 0 ? null : held.join(' · ')
}

function OfferRow(props: {
  readonly servers: PhoneServers
  readonly server: PhoneServer
  readonly names: AgentNames
}) {
  const { servers, server, names } = props
  const { offer } = server
  const busy = BUSY[server.phase] || server.job !== null
  const said = [
    offer.urgent ? 'Important fix' : null,
    offer.layers.map((each) => step(each, names)).join(', '),
    server.waiting ? 'waits for the chat to finish' : null,
  ]
    .filter((part) => part !== null)
    .join(' · ')
  return (
    <div className="lx-setting">
      <span className="lx-setting-name">Update Available</span>
      <span className="lx-setting-value" title={said}>
        {said}
      </span>
      {busy ? null : (
        <Button small onClick={() => void servers.update(server.id, 'all').catch(() => undefined)}>
          Update
        </Button>
      )}
    </div>
  )
}

export function ServerVersions(props: {
  readonly servers: PhoneServers
  readonly server: PhoneServer
  readonly names: AgentNames
}) {
  const { server, names } = props
  const { versions } = server
  const agents = agentsLine(server, names)
  return (
    <Group head="Versions">
      {server.offer.layers.length > 0 ? <OfferRow {...props} /> : null}
      <FactRow name="localixd" value={versions.localixd ?? 'Not known yet'} />
      <FactRow name="System" value={systemLine(server)} />
      {agents === null ? null : <FactRow name="Agents" value={agents} />}
      {versions.refused === null ? null : (
        <FactRow
          name={`localixd ${versions.refused.version} taken back`}
          value={versions.refused.why}
        />
      )}
    </Group>
  )
}
