/**
 * What a server of this phone holds and what is newer for it, in its sheet: when an update
 * waits, one row that names each layer's step (localixd 0.5.1 → 0.5.2) with Update, said first
 * as important when a layer is below the lowest safe version, and that it waits for the chat to
 * finish when a turn is running; then the versions it holds, and a localixd that was tried and
 * taken back with why. Updating shows as the install's steps above, as a repair does.
 */
import { Bot, Download, Layers, Server, Undo2 } from 'lucide-react'

import type { Local } from './local.ts'
import type { AgentKey, LocalServer } from './local-wire.ts'
import { BUSY } from './local-status.ts'
import { ActionRow, Row, Section } from './settings-parts.tsx'

type Available = LocalServer['offer']['layers'][number]

/** The agents as a person names them. */
const AGENT: { readonly [A in AgentKey]: string } = {
  claude: 'Claude Code',
  codex: 'Codex',
  llx: 'Localix CLI',
}

/** Each layer as a person names it. */
const LAYER: { readonly [L in Available['layer']]: (each: Available) => string } = {
  system: () => 'System packages',
  node: () => 'Node.js',
  localixd: () => 'localixd',
  agent: (each) => (each.agent === null ? 'An agent' : AGENT[each.agent]),
}

const step = (each: Available): string =>
  `${LAYER[each.layer](each)} ${each.from === null ? '' : `${each.from} → `}${each.to}`

/** The versions held, one line: what is not known is left out. */
function heldLine(server: LocalServer): string {
  const { versions } = server
  const parts = [
    versions.ubuntu === null ? null : `Ubuntu ${versions.ubuntu}`,
    versions.node === null ? null : `Node.js ${versions.node}`,
  ].filter((part) => part !== null)
  return parts.length === 0 ? 'Not known yet' : parts.join(' · ')
}

function agentsLine(server: LocalServer): string | null {
  const held = server.agents
    .map((agent) => {
      const version = server.versions.agents[agent]
      return version === undefined ? null : `${AGENT[agent]} ${version}`
    })
    .filter((part) => part !== null)
  return held.length === 0 ? null : held.join(' · ')
}

function OfferRow({ local, server }: { readonly local: Local; readonly server: LocalServer }) {
  const { offer } = server
  const busy = BUSY[server.phase] || server.job !== null
  const said = [
    offer.urgent ? 'Important fix' : null,
    offer.layers.map(step).join(', '),
    server.waiting ? 'waits for the chat to finish' : null,
  ]
    .filter((part) => part !== null)
    .join(' · ')
  return (
    <ActionRow
      icon={Download}
      label="Update available"
      detail={said}
      action={
        busy
          ? null
          : {
              label: 'Update',
              run: () => void local.update(server.id, 'all').catch(() => undefined),
            }
      }
      share={null}
      busy={false}
    />
  )
}

export function ServerVersions({
  local,
  server,
}: {
  readonly local: Local
  readonly server: LocalServer
}) {
  const { versions } = server
  const agents = agentsLine(server)
  return (
    <Section title="Versions">
      {server.offer.layers.length > 0 ? <OfferRow local={local} server={server} /> : null}
      <Row icon={Server} label="localixd" detail={versions.localixd ?? 'Not known yet'} />
      <Row icon={Layers} label="System" detail={heldLine(server)} />
      {agents === null ? null : <Row icon={Bot} label="Agents" detail={agents} />}
      {versions.refused === null ? null : (
        <Row
          icon={Undo2}
          label={`localixd ${versions.refused.version} taken back`}
          detail={versions.refused.why}
        />
      )}
    </Section>
  )
}
