/**
 * The name a connection shows: a server of this phone's own name as it is now (renamed, it reads
 * at once, the page going on as it was), any other the name its form saved.
 */
import { useSyncExternalStore } from 'react'

import type { Connection } from './connections.ts'
import type { Local } from './local.ts'

const NO_SERVERS = { subscribe: () => () => undefined, snapshot: () => null }

/** The name of `connection` in `local`'s servers, or the saved one. */
export function nameOf(connection: Connection, servers: readonly { id: string; name: string }[]) {
  const own = connection.local
  return servers.find((server) => server.id === own)?.name ?? connection.name
}

/** `nameOf`, kept in step with the phone's servers. */
export function useConnectionName(connection: Connection, local: Local | null): string {
  const source = local ?? NO_SERVERS
  const state = useSyncExternalStore(source.subscribe, source.snapshot)
  return nameOf(connection, state?.servers ?? [])
}
