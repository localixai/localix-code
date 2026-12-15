/**
 * The daemons a page connects to over the loopback port: several kept at once, each with its name,
 * port, device token and the folder open now (where its new chats start; the projects opened
 * before are localixd's, one list for every client), one of them current. A server the device runs
 * for itself is one of them too, marked by its id (`local`): its port and token come from the
 * device as the chat connects. They are kept on a shelf the page gives (the browser's
 * `localStorage`) under the page's own key; what an older version kept (one daemon, no list) is
 * read through `older` as a list of one, and what no longer reads is left out.
 */
import type { Settings } from './settings.ts'

export interface Shelf {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

/** One daemon the page knows. */
export interface Connection extends Settings {
  readonly id: string
  readonly name: string
  /** The id of the server this device runs for itself, when it is one. */
  readonly local?: string | undefined
}

/** A daemon as a form gives it, before it has an id. */
export type NewConnection = Omit<Connection, 'id'>

export interface Connections {
  readonly current: Connection | null
  readonly all: readonly Connection[]
}

interface Kept {
  readonly current: string
  readonly all: readonly Connection[]
}

const NONE: Connections = { current: null, all: [] }

/** The name a daemon is shown by when the person gave none. */
export const defaultName = (port: number): string => `127.0.0.1:${port}`

function newId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8))
  return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

function isConnection(value: unknown): value is Connection {
  if (typeof value !== 'object' || value === null) return false
  const { id, name, port, token, folder, local } = value as Record<string, unknown>
  return (
    (local === undefined || typeof local === 'string') &&
    typeof id === 'string' &&
    typeof name === 'string' &&
    typeof port === 'number' &&
    typeof token === 'string' &&
    typeof folder === 'string'
  )
}

export interface ConnectionsPlace {
  readonly shelf: Shelf
  /** The page's key on the shelf. */
  readonly key: string
  /** What an older version kept: one daemon, read as a list of one. */
  readonly older?: () => Settings | null
}

/** What `place` keeps: its list, or an older version's one daemon read as a list of one. */
function keptIn(place: ConnectionsPlace): Kept | null {
  const { shelf, key } = place
  const raw = shelf.getItem(key)
  if (raw === null) {
    const older = place.older?.() ?? null
    if (older === null) return null
    const only = { ...older, id: newId(), name: defaultName(older.port) }
    return { current: only.id, all: [only] }
  }
  let value: unknown
  try {
    value = JSON.parse(raw)
  } catch {
    // Not JSON: something else wrote the key; there is nothing kept to read.
    return null
  }
  if (typeof value !== 'object' || value === null) return null
  const { current, all } = value as Record<string, unknown>
  if (typeof current !== 'string' || !Array.isArray(all)) return null
  return { current, all: all.filter(isConnection) }
}

type Server = { readonly id: string; readonly name: string }

/**
 * `all` in step with the servers this device runs: one connection each, named as the server is,
 * a new one made by `make`, none for a server that is gone.
 */
function synced(
  all: readonly Connection[],
  servers: readonly Server[],
  make: (server: Server) => NewConnection,
): Connection[] {
  const named = new Map(servers.map((server) => [server.id, server.name]))
  const seen = new Set<string>()
  // One connection a server: a copy an older version kept beside the first is let go.
  const left = all.flatMap((each) => {
    if (each.local === undefined) return [each]
    const name = named.get(each.local)
    if (name === undefined || seen.has(each.local)) return []
    seen.add(each.local)
    return [{ ...each, name }]
  })
  const added = servers
    .filter((server) => !left.some((each) => each.local === server.id))
    .map((server) => ({ ...make(server), id: newId() }))
  return [...left, ...added]
}

/** The kept daemons of one page, and the ways to change them. */
export function connectionsIn(place: ConnectionsPlace) {
  const { shelf, key } = place
  const readKept = (): Kept | null => keptIn(place)
  const keep = (kept: Kept): void => shelf.setItem(key, JSON.stringify(kept))

  /** The kept daemons and the current one (the first when the current one is gone). */
  function read(): Connections {
    const kept = readKept()
    if (kept === null || kept.all.length === 0) return NONE
    const current = kept.all.find((each) => each.id === kept.current) ?? kept.all[0] ?? null
    return { current, all: kept.all }
  }

  return {
    read,
    /**
     * Adds a daemon and makes it current. A server of this device has one connection: adding it
     * again (two ways may bring the one just made) makes that one current.
     */
    add(given: NewConnection): Connection {
      const { all } = read()
      const had =
        given.local === undefined ? undefined : all.find((each) => each.local === given.local)
      const added = had ?? { ...given, id: newId() }
      keep({ current: added.id, all: had ? all : [...all, added] })
      return added
    },
    /** Replaces a kept daemon by its id, in its place, and makes it current. */
    replace(changed: Connection): void {
      const { all } = read()
      keep({
        current: changed.id,
        all: all.map((each) => (each.id === changed.id ? changed : each)),
      })
    },
    /** Makes a kept daemon current; an id not kept changes nothing. */
    choose(id: string): void {
      const { all } = read()
      if (all.some((each) => each.id === id)) keep({ current: id, all })
    },
    /** Forgets a daemon; when it was current, the first one left is. */
    remove(id: string): void {
      const { current, all } = read()
      const left = all.filter((each) => each.id !== id)
      const next = current?.id === id ? left[0]?.id : current?.id
      keep({ current: next ?? '', all: left })
    },
    /**
     * Opens `folder` on a kept daemon, which becomes current: the folder is the project open
     * there. The list of projects is localixd's: the chat holds the folder open and it records it.
     */
    openProject(id: string, folder: string): void {
      const kept = readKept()
      if (kept === null || !kept.all.some((each) => each.id === id)) return
      const all = kept.all.map((each) => {
        if (each.id !== id) return each
        const { projects: _older, ...rest } = each as Connection & { readonly projects?: unknown }
        return { ...rest, folder }
      })
      keep({ current: id, all })
    },
    /**
     * Keeps the connections in step with the servers this device runs: one for each (named as it
     * is, made by `make`), none for a server that is gone. Read only from a list the device gave,
     * never from a failure.
     */
    syncLocal(servers: readonly Server[], make: (server: Server) => NewConnection): void {
      const kept = readKept()
      const all = kept?.all ?? []
      const next = synced(all, servers, make)
      const changed =
        next.length !== all.length || next.some((each, at) => each.name !== all[at]?.name)
      if (!changed) return
      const current = next.some((each) => each.id === kept?.current) ? kept?.current : next[0]?.id
      keep({ current: current ?? '', all: next })
    },
  }
}

export type ConnectionsShelf = ReturnType<typeof connectionsIn>
