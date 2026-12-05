/**
 * A cover over the chat while its server is one of this phone's and stands stopped or failed:
 * the core, which only knows it cannot reach localixd, would say it is starting it. The cover
 * says what is so, why when it failed, and offers Start, which starts it in place; the chat
 * reconnects by itself once it runs.
 */
import { Play } from 'lucide-react'
import { useState, useSyncExternalStore } from 'react'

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

export function StoppedCover({
  local,
  id,
}: {
  readonly local: Local | null
  readonly id: string | undefined
}) {
  const state = useSyncExternalStore(local?.subscribe ?? NONE, () => local?.snapshot() ?? null)
  const [starting, setStarting] = useState(false)
  const server = state?.servers.find((each) => each.id === id)
  const cover = server ? coverOf(server) : null
  if (!local || !server || !cover) return null
  const start = (): void => {
    feel('choice')
    setStarting(true)
    void local.start(server.id).finally(() => setStarting(false))
  }
  return (
    <div className="phone-stopped" role="status">
      <p className="phone-stopped-title">{cover.title}</p>
      {cover.why ? <p className="phone-stopped-why">{cover.why}</p> : null}
      <button
        type="button"
        className="phone-primary phone-stopped-start"
        disabled={starting}
        onClick={start}
      >
        <Play className="size-4" aria-hidden />
        Start
      </button>
    </div>
  )
}
