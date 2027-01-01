/**
 * A server's screen while it does not run: the lab's mark over its name and where it stands, why
 * where it stopped by itself, and Start at the thumb. What else is done to it is one step away, and
 * another server of the phone is a row that turns to it. Running, a server has no screen of its own:
 * the window opens on it, and the same acts are on its page there.
 */
import type { PhoneServer, PhoneServers } from '@localix-code/contracts'

import { Button } from '../controls/button.tsx'
import { FirstLook } from '../first-run/first-look.tsx'
import { FirstHint, FirstPage } from '../first-run/first-parts.tsx'
import { Group, Row } from '../controls/setting-rows.tsx'
import { attempt } from './attempt.ts'
import { BUSY, statusOf } from './server-words.ts'

export function ServerHome(props: {
  readonly servers: PhoneServers
  readonly server: PhoneServer
  /** The phone's other servers. */
  readonly others: readonly PhoneServer[]
  readonly pick: (id: string) => void
  /** A computer of the account to turn to instead; none where there is none. */
  readonly computer?: { readonly name: string; readonly go: () => void } | null
  /** Opens its sheet. */
  readonly manage: () => void
}) {
  const { servers, server, others, computer } = props
  const busy = BUSY[server.phase]
  return (
    <FirstPage at="server-home">
      <FirstLook title={server.name} lead={statusOf(server)}>
        {server.phase === 'failed' && server.why !== null ? (
          <FirstHint problem>{server.why}</FirstHint>
        ) : null}
        <div className="lx-dpanel">
          <Group>
            <Row name="Server Settings" open={props.manage} />
            {others.map((other) => (
              <Row
                key={other.id}
                name={other.name}
                value={statusOf(other)}
                open={() => props.pick(other.id)}
              />
            ))}
            {computer ? <Row name={`Use ${computer.name}`} open={computer.go} /> : null}
          </Group>
        </div>
        <Button look="ink" block disabled={busy} onClick={() => attempt(servers.start(server.id))}>
          {busy ? statusOf(server) : 'Start'}
        </Button>
      </FirstLook>
    </FirstPage>
  )
}
