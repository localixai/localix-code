/**
 * What stands where a new chat would while its server is one of this phone's and stands stopped
 * or failed (the window around it stays whole): the core, which only knows it cannot reach
 * localixd, would say it is starting it. The cover says what is so, why when it failed (else
 * what comes back when it runs), and offers Start, which starts it in place. Once the server runs
 * again (from here, its sheet or by itself) a chat that gave up on it is asked to connect again,
 * as its Retry would.
 */
import type { Phase, PhoneServers } from '@localix-code/contracts'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'

import { Button } from '../controls/button.tsx'
import { feelTouch } from '../lib/feel.ts'
import { coverOf, reconnects } from './server-words.ts'

export function StoppedCover(props: {
  readonly servers: PhoneServers
  readonly id: string
  /** The chat's connection to localixd, as the core has it. */
  readonly connection: Phase
  /** Has the chat connect again (its Retry). */
  readonly reconnect: () => void
}) {
  const { servers, id, connection, reconnect } = props
  const state = useSyncExternalStore(servers.subscribe, servers.snapshot)
  const [starting, setStarting] = useState(false)
  const server = state.servers.find((each) => each.id === id)
  const phase = server?.phase
  // Asked once, as the server comes to run: a chat that then fails for another reason keeps its
  // own Retry rather than being asked again and again.
  const latest = useRef({ connection, reconnect })
  latest.current = { connection, reconnect }
  useEffect(() => {
    if (phase !== undefined && reconnects(phase, latest.current.connection)) {
      latest.current.reconnect()
    }
  }, [phase])
  const cover = server ? coverOf(server) : null
  if (!server || !cover) return null
  const start = (): void => {
    feelTouch('press')
    setStarting(true)
    void servers.start(server.id).finally(() => setStarting(false))
  }
  return (
    <div className="lx-server-stopped" role="status">
      <p className="lx-server-stopped-title">{cover.title}</p>
      <p className="lx-server-stopped-why">
        {cover.why ?? 'Its chats, files and terminals come back when it runs.'}
      </p>
      <Button look="ink" disabled={starting} onClick={start}>
        Start
      </Button>
    </div>
  )
}
