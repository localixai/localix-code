/**
 * One server of this phone, in the ui's sheet: its name and state, then what a person does to it
 * (`server-own.tsx`: start or stop with its install's line, rename, repair, its agents' keys,
 * what it holds, and Remove last; the asks are the ui's dialog, so the sheet never moves). Reopened, it shows where the install is, since
 * the install is the app's and goes on with the sheet closed.
 */
import type { PhoneAgent, PhoneServer, PhoneServers } from '@localix-code/contracts'

import { Drawer } from '../controls/drawer.tsx'
import { Group, Row } from '../home/daemon-rows.tsx'
import { ServerActs, ServerPower, useServer } from './server-own.tsx'
import type { AgentNames } from './server-versions.tsx'
import { STEPS_SHOWN, headOf } from './server-words.ts'

export interface ServerSheetProps {
  readonly servers: PhoneServers
  /** The server shown; null for none. */
  readonly id: string | null
  readonly close: () => void
  readonly names: AgentNames
  /** Opens the agents panel of the server the chat is on; null where it is another. */
  readonly openAgents: (() => void) | null
  /** Opens the keys of its agents. */
  readonly keys: (id: string) => void
  /** After it was removed. */
  readonly removed: (id: string) => void
}

function agentsLine(agents: readonly PhoneAgent[], names: AgentNames): string {
  return agents.length === 0 ? 'None yet' : agents.map((agent) => names[agent]).join(', ')
}

function Body(props: ServerSheetProps & { readonly server: PhoneServer }) {
  const { servers, server, names, openAgents, keys, removed, close } = props
  const line = server.job !== null && STEPS_SHOWN[server.phase]
  return (
    <div className="lx-server-sheet lx-dpanel">
      <div className="lx-dstatus">
        <span className="lx-dstatus-text">
          <span className="lx-dstatus-name" data-phase={server.phase}>
            {server.name}
          </span>
          <span className="lx-dstatus-said">{headOf(server, line)}</span>
        </span>
      </div>
      <ServerPower servers={servers} server={server} />
      {openAgents ? (
        <Group>
          <Row name="Agents" value={agentsLine(server.agents, names)} open={openAgents} />
        </Group>
      ) : null}
      <ServerActs
        servers={servers}
        server={server}
        names={names}
        keys={keys}
        removed={(id) => {
          close()
          removed(id)
        }}
      />
    </div>
  )
}

export function ServerSheet(props: ServerSheetProps) {
  const { servers, id, close } = props
  const server = useServer(servers, id)
  return (
    <Drawer open={server !== null} close={close} title={server?.name ?? 'Server'} stops={STOPS}>
      <div className="lx-server-scroll">
        {server === null ? null : <Body key={server.id} {...props} server={server} />}
      </div>
    </Drawer>
  )
}

/** Most of the screen, then all of it: the sheet holds more than half a screen of rows. */
const STOPS: readonly number[] = [0.7, 1]
