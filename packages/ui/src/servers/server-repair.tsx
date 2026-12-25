/**
 * A server of this phone put right again: its steps taken anew, watched as a start's wait is
 * (`first-run/agent-coming.tsx`), the phone in the ring. It leads back to the window by itself once
 * the server runs, since nothing is left to choose; where it stopped, why, and the act that takes it
 * up again, or the way back to the server's own screen.
 */
import type { PhoneServer, PhoneServers } from '@localix-code/contracts'
import { useEffect, useRef } from 'react'

import { Button } from '../controls/button.tsx'
import { Parts, useStopped } from '../first-run/agent-coming.tsx'
import { FirstHint } from '../first-run/first-parts.tsx'
import { serverParts, shareOf } from '../first-run/start-parts.ts'
import { StartRing } from '../first-run/start-ring.tsx'
import { StartScreen } from '../first-run/start-screen.tsx'
import { Icon } from '../icons/icon.tsx'
import { feelTouch } from '../lib/feel.ts'
import { attempt } from './attempt.ts'

export function ServerRepair(props: {
  readonly servers: PhoneServers
  readonly server: PhoneServer
  /** Leaves for the server as it now is. */
  readonly open: () => void
}) {
  const { servers, server, open } = props
  const runs = server.phase === 'running'
  const stopped = server.phase === 'failed' ? (server.why ?? 'The repair stopped.') : null
  useStopped(stopped)
  // Its steps start a moment after it is asked: only one seen at work has come to its end.
  const worked = useRef(false)
  if (!runs) worked.current = true
  const latest = useRef(open)
  latest.current = open
  useEffect(() => {
    if (!runs || !worked.current) return
    feelTouch('success')
    latest.current()
  }, [runs])
  const parts = serverParts(server)
  const title = stopped === null ? 'Repairing This Phone' : 'The Repair Stopped'
  return (
    <StartScreen
      at="repair"
      order={0}
      head={{}}
      moment
      mark={
        <StartRing share={shareOf(parts)} label={title} stopped={stopped !== null}>
          <Icon name="phone" size={40} />
        </StartRing>
      }
      title={title}
      lead={stopped ?? 'Your projects and chats stay as they are.'}
      foot={
        stopped === null ? (
          <FirstHint>You can leave. This goes on by itself.</FirstHint>
        ) : (
          <>
            <Button look="ink" block onClick={() => attempt(servers.start(server.id))}>
              Try Again
            </Button>
            <Button block onClick={open}>
              Not Now
            </Button>
          </>
        )
      }
    >
      <Parts parts={parts} />
    </StartScreen>
  )
}
