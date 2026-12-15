/**
 * One server of this phone, in the ui's sheet: its name and state, its install's line while it is
 * set up (and where it stopped, with why and Retry, when it failed), then what a person does to
 * it: start or stop, rename, repair (every step again, their files kept), remove (with the room it
 * frees; both ask in the ui's dialog, so the sheet never moves), its agents and their keys, and
 * what it holds with the update that waits for it. Reopened, it shows where the install is, since
 * the install is the app's and goes on with the sheet closed.
 */
import type { PhoneAgent, PhonePhase, PhoneServer, PhoneServers } from '@localix-code/contracts'
import { SettingsNotice } from '@localix-code/ui-kit'
import { useState, useSyncExternalStore } from 'react'

import { Button } from '../controls/button.tsx'
import { Drawer } from '../controls/drawer.tsx'
import { Group, Row } from '../home/daemon-rows.tsx'
import { InstallLine } from './install-line.tsx'
import { RemoveServer, RenameServer } from './server-asks.tsx'
import type { AgentNames } from './server-versions.tsx'
import { ServerVersions } from './server-versions.tsx'
import { BUSY, POWER_SHOWN, STEPS_SHOWN, headOf } from './server-words.ts'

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

type Asked = 'rename' | 'remove' | null
type Power = (servers: PhoneServers, id: string) => Promise<void>
const START: Power = (servers, id) => servers.start(id)
const STOP: Power = (servers, id) => servers.stop(id)

/**
 * The head's one push button, always in its place so the sheet never changes height as the server
 * stops or starts: a running server stops, a stopped one starts, and while it moves the button says
 * so and waits (`run` null).
 */
const POWER: {
  readonly [P in PhonePhase]: { readonly label: string; readonly run: Power | null }
} = {
  stopped: { label: 'Start', run: START },
  installing: { label: 'Installing…', run: null },
  starting: { label: 'Starting…', run: null },
  running: { label: 'Stop', run: STOP },
  stopping: { label: 'Stopping…', run: null },
  failed: { label: 'Start', run: START },
}

/** Runs an act; what failed shows in the server's own state, which the shell tells. */
const act = (job: Promise<void>) => void job.catch(() => undefined)

function agentsLine(agents: readonly PhoneAgent[], names: AgentNames): string {
  return agents.length === 0 ? 'None yet' : agents.map((agent) => names[agent]).join(', ')
}

function Head(props: ServerSheetProps & { readonly server: PhoneServer; readonly line: boolean }) {
  const { servers, server, line } = props
  const power = POWER[server.phase]
  const run = power.run
  return (
    <div className="lx-dstatus">
      <span className="lx-dstatus-text">
        <span className="lx-dstatus-name" data-phase={server.phase}>
          {server.name}
        </span>
        <span className="lx-dstatus-said">{headOf(server, line)}</span>
      </span>
      {POWER_SHOWN[server.phase] ? (
        <Button
          disabled={run === null}
          onClick={run ? () => act(run(servers, server.id)) : undefined}
        >
          {power.label}
        </Button>
      ) : null}
    </div>
  )
}

function Body(props: ServerSheetProps & { readonly server: PhoneServer }) {
  const { servers, server, names, openAgents, keys, removed, close } = props
  const [asked, ask] = useState<Asked>(null)
  const failed = server.phase === 'failed'
  const line = server.job !== null && STEPS_SHOWN[server.phase]
  return (
    <div className="lx-server-sheet lx-dpanel">
      <Head {...props} line={line} />
      {line && server.job !== null ? <InstallLine job={server.job} failed={failed} /> : null}
      {failed ? (
        <div className="lx-server-failed">
          <SettingsNotice>{server.why ?? 'The server stopped.'}</SettingsNotice>
          <Button look="ink" block onClick={() => act(servers.start(server.id))}>
            Retry
          </Button>
        </div>
      ) : null}
      <Group head="Server">
        <Row name="Rename" open={() => ask('rename')} />
        {BUSY[server.phase] ? null : (
          <Row
            name="Repair"
            value="Every step again; your files stay"
            open={() => act(servers.repair(server.id))}
          />
        )}
        <Row name="Remove" open={() => ask('remove')} />
      </Group>
      <Group head="Agents">
        {openAgents ? (
          <Row name="Agents" value={agentsLine(server.agents, names)} open={openAgents} />
        ) : null}
        <Row name="Keys" value="An API key or token instead" open={() => keys(server.id)} />
      </Group>
      <ServerVersions servers={servers} server={server} names={names} />
      <RenameServer
        open={asked === 'rename'}
        name={server.name}
        save={(name) => act(servers.rename(server.id, name))}
        close={() => ask(null)}
      />
      <RemoveServer
        open={asked === 'remove'}
        servers={servers}
        id={server.id}
        name={server.name}
        removed={() => {
          close()
          removed(server.id)
        }}
        close={() => ask(null)}
      />
    </div>
  )
}

export function ServerSheet(props: ServerSheetProps) {
  const { servers, id, close } = props
  const { servers: all } = useSyncExternalStore(servers.subscribe, servers.snapshot)
  const server = all.find((each) => each.id === id) ?? null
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
