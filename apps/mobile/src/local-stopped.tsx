/**
 * A cover over the chat while its server is one of this phone's and stands stopped or failed:
 * the core, which only knows it cannot reach localixd, would say it is starting it. The cover
 * says what is so, why when it failed, and offers Start, which starts it in place. Once the
 * server runs again (from here, its sheet or by itself) a chat that gave up on it is asked to
 * connect again, as its Retry would.
 */
import { Button } from '@localix-code/ui'
import type { Phase as ConnectionPhase } from '@localix-code/contracts'
import { Play } from 'lucide-react'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'

import { feel } from './haptics.ts'
import type { Local } from './local.ts'
import type { LocalServer, Phase } from './local-wire.ts'

/** How each phase reads on the cover; null where the chat needs none. */
const COVERS: { readonly [P in Phase]: ((name: string) => string) | null } = {
  stopped: (name) => `${name} is stopped`,
  failed: (name) => `${name} stopped`,
  installing: null,
  starting: null,
  running: null,
  stopping: null,
}

/** What the cover says for a server; null when the chat needs none. */
export function coverOf(server: LocalServer): { title: string; why: string | null } | null {
  const said = COVERS[server.phase]
  return said ? { title: said(server.name), why: server.why } : null
}

const NONE = (): (() => void) => () => undefined

/** The chat's phases in which it no longer tries to reach localixd by itself. */
const GAVE_UP: readonly ConnectionPhase[] = ['failed', 'stopped', 'missing']

/** Whether a chat in `connection` connects again now that its server stands in `server`. */
export function reconnects(server: Phase, connection: ConnectionPhase): boolean {
  return server === 'running' && GAVE_UP.includes(connection)
}

export function StoppedCover({
  local,
  id,
  connection,
  reconnect,
}: {
  readonly local: Local | null
  readonly id: string | undefined
  /** The chat's connection to localixd, as the core has it. */
  readonly connection: ConnectionPhase
  /** Has the chat connect again (its Retry). */
  readonly reconnect: () => void
}) {
  const state = useSyncExternalStore(local?.subscribe ?? NONE, () => local?.snapshot() ?? null)
  const [starting, setStarting] = useState(false)
  const server = state?.servers.find((each) => each.id === id)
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
  if (!local || !server || !cover) return null
  const start = (): void => {
    feel('press')
    setStarting(true)
    void local.start(server.id).finally(() => setStarting(false))
  }
  return (
    <div className="phone-stopped" role="status">
      <p className="phone-stopped-title">{cover.title}</p>
      {cover.why ? <p className="phone-stopped-why">{cover.why}</p> : null}
      <Button look="ink" block className="phone-stopped-start" disabled={starting} onClick={start}>
        <span className="flex items-center gap-2">
          <Play className="size-4" aria-hidden />
          Start
        </span>
      </Button>
    </div>
  )
}
