/**
 * What a person does to a server of this phone, as the two parts every place of it shows (its
 * sheet, `server-sheet.tsx`; its page in Settings' Machines, `machines-page.tsx`): `ServerPower`,
 * the one push button that starts or stops it, always in its place, with its install's line while
 * it is set up and where it stopped, why and Retry when it failed; and `ServerActs`, the rest in
 * the order a person needs it: rename and repair, its agents' keys, what it holds, and last and
 * red, alone, Remove (which asks first, with the room it frees). Keys opens as the next page of the
 * sheet it is in (`SheetStack`), else as the host's own sheet.
 */
import type { PhonePhase, PhoneServer, PhoneServers } from '@localix-code/contracts'
import { SettingsNotice } from '@localix-code/ui-kit'
import { useState, useSyncExternalStore } from 'react'

import { Button } from '../controls/button.tsx'
import { useSheetStack } from '../controls/sheet-stack.tsx'
import { Group, Row } from '../home/daemon-rows.tsx'
import type { StatusLine } from '../machines/machine-list.ts'
import { InstallLine } from './install-line.tsx'
import { RemoveServer, RenameServer } from './server-asks.tsx'
import { ServerKeysPage } from './server-keys.tsx'
import type { AgentNames } from './server-versions.tsx'
import { ServerVersions } from './server-versions.tsx'
import { showToast } from '../toast/store.ts'
import { BUSY, POWER_SHOWN, STEPS_SHOWN, statusOf, whyOf } from './server-words.ts'

type Power = (servers: PhoneServers, id: string) => Promise<void>
const START: Power = (servers, id) => servers.start(id)
const STOP: Power = (servers, id) => servers.stop(id)

/** The button's words in each phase; while the server moves it says so and waits (`run` null). */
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

/** Gives server `id` its new name; one refused is said, as nothing of the server's state tells it. */
const rename = (servers: PhoneServers, id: string, name: string) =>
  void servers.rename(id, name).catch((error: unknown) => showToast(whyOf(error), 'error'))

/** The server by its id, as the shell tells it now; null once it is gone. */
export function useServer(servers: PhoneServers, id: string | null): PhoneServer | null {
  const { servers: all } = useSyncExternalStore(servers.subscribe, servers.snapshot)
  return all.find((each) => each.id === id) ?? null
}

/**
 * The server's state at the top of its page, always the server's own phase in a word, as the
 * machines' list and the drawer say it: while it runs, under that word what localixd says of
 * itself (`running`: its version, how long it is up, or why the chat cannot use it); otherwise
 * "A server of this phone", since a page that keeps asking a stopped server would say
 * "Starting…" of one a person stopped.
 */
export function ServerState(props: { readonly server: PhoneServer; readonly running: StatusLine }) {
  const { server } = props
  if (server.phase === 'running') return <>{props.running(statusOf(server))}</>
  return (
    <div className="lx-dstatus">
      <span className="lx-dstatus-text">
        <span className="lx-dstatus-name" role="status" data-phase={server.phase}>
          {statusOf(server)}
        </span>
        <span className="lx-dstatus-said">A server of this phone</span>
      </span>
    </div>
  )
}

export function ServerPower(props: {
  readonly servers: PhoneServers
  readonly server: PhoneServer
}) {
  const { servers, server } = props
  const power = POWER[server.phase]
  const run = power.run
  const failed = server.phase === 'failed'
  return (
    <div className="lx-server-power">
      {server.job !== null && STEPS_SHOWN[server.phase] ? (
        <InstallLine job={server.job} failed={failed} />
      ) : null}
      {failed ? <SettingsNotice>{server.why ?? 'The server stopped.'}</SettingsNotice> : null}
      {failed ? (
        <Button look="ink" block onClick={() => act(servers.start(server.id))}>
          Retry
        </Button>
      ) : null}
      {POWER_SHOWN[server.phase] ? (
        <Button
          block
          disabled={run === null}
          onClick={run ? () => act(run(servers, server.id)) : undefined}
        >
          {power.label}
        </Button>
      ) : null}
    </div>
  )
}

type Asked = 'rename' | 'remove' | null

export function ServerActs(props: {
  readonly servers: PhoneServers
  readonly server: PhoneServer
  readonly names: AgentNames
  /** Opens the keys of its agents where it is in no sheet's stack (Settings' page). */
  readonly keys?: (id: string) => void
  /** After it was removed. */
  readonly removed: (id: string) => void
}) {
  const { servers, server, names } = props
  const [asked, ask] = useState<Asked>(null)
  const stack = useSheetStack()
  const keys = () =>
    stack
      ? stack.push({
          title: 'Keys',
          body: (
            <div className="lx-server-scroll">
              <ServerKeysPage servers={servers} id={server.id} />
            </div>
          ),
        })
      : props.keys?.(server.id)
  return (
    <>
      <Group>
        <Row name="Rename" open={() => ask('rename')} />
        {BUSY[server.phase] ? null : (
          <Row
            name="Repair"
            detail="Every step again; your files stay"
            open={() => act(servers.repair(server.id))}
          />
        )}
        <Row name="Keys" detail="An API key or token instead" open={keys} />
      </Group>
      <ServerVersions servers={servers} server={server} names={names} />
      <Group>
        <Row name={`Remove ${server.name}`} danger open={() => ask('remove')} />
      </Group>
      <RenameServer
        open={asked === 'rename'}
        name={server.name}
        save={(name) => rename(servers, server.id, name)}
        close={() => ask(null)}
      />
      <RemoveServer
        open={asked === 'remove'}
        servers={servers}
        id={server.id}
        name={server.name}
        removed={() => props.removed(server.id)}
        close={() => ask(null)}
      />
    </>
  )
}
