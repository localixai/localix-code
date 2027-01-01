/**
 * What is done to a server of this phone, as rows, the same wherever they stand: on its page in the
 * window (`MachinesSlot.own`), and in the sheet of its screen while it is stopped
 * (`server-sheet.tsx`). Stop while it runs; its name and a repair; last and red, alone, Remove. The
 * two that ask something first ask in the ui's dialog.
 */
import type { PhoneServer, PhoneServers } from '@localix-code/contracts'
import { useState } from 'react'

import { Group, Row } from '../controls/setting-rows.tsx'
import { attempt } from './attempt.ts'
import { RemoveServer, RenameServer } from './server-asks.tsx'
import { BUSY } from './server-words.ts'

export interface ServerActsProps {
  readonly servers: PhoneServers
  readonly server: PhoneServer
  /** A repair began: its steps are watched as a setup's are. */
  readonly repairing: () => void
  /** Begins another server on the phone; none where the place has its own way to add one. */
  readonly another?: () => void
}

export function ServerActs({ servers, server, repairing, another }: ServerActsProps) {
  const [asked, ask] = useState<'rename' | 'remove' | null>(null)
  // Watched once the phone took it: a server that still runs would read as one already repaired.
  const repair = (): void => attempt(servers.repair(server.id).then(repairing))
  return (
    <>
      <Group>
        {server.phase === 'running' ? (
          <Row name="Stop" act open={() => attempt(servers.stop(server.id))} />
        ) : null}
        <Row name="Rename" open={() => ask('rename')} />
        {BUSY[server.phase] ? null : (
          <Row name="Repair" act detail="Linux and localixd again; your files stay" open={repair} />
        )}
        {another ? (
          <Row name="New Server" detail="Beside this one, with its own files" open={another} />
        ) : null}
      </Group>
      <Group>
        <Row name="Remove Server" danger open={() => ask('remove')} />
      </Group>
      <RenameServer
        open={asked === 'rename'}
        name={server.name}
        save={(name) => attempt(servers.rename(server.id, name))}
        close={() => ask(null)}
      />
      <RemoveServer
        open={asked === 'remove'}
        servers={servers}
        id={server.id}
        name={server.name}
        removed={() => ask(null)}
        close={() => ask(null)}
      />
    </>
  )
}
