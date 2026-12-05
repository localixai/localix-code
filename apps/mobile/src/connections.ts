/**
 * The daemons this phone connects to: several kept at once, each with its name, port, device
 * token, its projects (folders on that machine the person opened, newest first) and the one open
 * now, where its new chats start; one daemon is current. The top bar's first crumb
 * switches between them, and the setup form adds or edits one. A server this phone runs for itself
 * is one of them too, named by its id in the app's shell (`local`): its port and token are the
 * shell's, asked for as the chat connects. They live in the WebView's `localStorage`; what an
 * older version kept there (one daemon, no list) is read as a list of one.
 */
import type { Local } from './local.ts'
import type { AgentKey } from './local-wire.ts'
import type { Settings, Shelf } from './settings.ts'
import { readSettings } from './settings.ts'

/** One daemon the phone knows. */
export interface Connection extends Settings {
  readonly id: string
  readonly name: string
  /** The folders opened before, newest first; the open one is `folder`. */
  readonly projects?: readonly string[] | undefined
  /** The id of the server this phone runs for itself, when it is one. */
  readonly local?: string | undefined
}

/** A daemon as the setup form gives it, before it has an id. */
export type NewConnection = Omit<Connection, 'id' | 'projects'>

/** As many projects as a server keeps. */
const MAX_PROJECTS = 20

/** A server's projects: the open one first, then the ones opened before, each once. */
export function projectsOf(connection: Connection): readonly string[] {
  return [...new Set([connection.folder, ...(connection.projects ?? [])])]
}

export interface Connections {
  readonly current: Connection | null
  readonly all: readonly Connection[]
}

interface Kept {
  readonly current: string
  readonly all: readonly Connection[]
}

const KEY = 'localix.mobile.daemons'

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

/** A kept daemon with only the projects that read as paths. */
function withProjects(connection: Connection): Connection {
  const kept: unknown = connection.projects
  if (kept === undefined) return connection
  const projects = Array.isArray(kept)
    ? kept.filter((path): path is string => typeof path === 'string' && path.startsWith('/'))
    : []
  return { ...connection, projects }
}

function readKept(shelf: Shelf): Kept | null {
  const raw = shelf.getItem(KEY)
  if (raw === null) {
    const older = readSettings(shelf)
    if (older === null) return null
    const only = { ...older, id: newId(), name: defaultName(older.port) }
    return { current: only.id, all: [only] }
  }
  let value: unknown
  try {
    value = JSON.parse(raw)
  } catch {
    return null
  }
  if (typeof value !== 'object' || value === null) return null
  const { current, all } = value as Record<string, unknown>
  if (typeof current !== 'string' || !Array.isArray(all)) return null
  return { current, all: all.filter(isConnection).map(withProjects) }
}

const keep = (shelf: Shelf, kept: Kept): void => shelf.setItem(KEY, JSON.stringify(kept))

/** The kept daemons and the current one (the first when the current one is gone). */
export function readConnections(shelf: Shelf): Connections {
  const kept = readKept(shelf)
  if (kept === null || kept.all.length === 0) return NONE
  const current = kept.all.find((each) => each.id === kept.current) ?? kept.all[0] ?? null
  return { current, all: kept.all }
}

/**
 * Adds a daemon and makes it current. A server of this phone has one connection: adding it again
 * (the setup's and the list of servers' both bring the one just made) makes that one current.
 */
export function addConnection(shelf: Shelf, given: NewConnection): Connection {
  const { all } = readConnections(shelf)
  const had = given.local === undefined ? undefined : all.find((each) => each.local === given.local)
  const added = had ?? { ...given, id: newId() }
  keep(shelf, { current: added.id, all: had ? all : [...all, added] })
  return added
}

/** Replaces a kept daemon by its id, in its place, and makes it current. */
export function replaceConnection(shelf: Shelf, changed: Connection): void {
  const { all } = readConnections(shelf)
  keep(shelf, {
    current: changed.id,
    all: all.map((each) => (each.id === changed.id ? changed : each)),
  })
}

/** Makes a kept daemon current; an id not kept changes nothing. */
export function chooseConnection(shelf: Shelf, id: string): void {
  const { all } = readConnections(shelf)
  if (all.some((each) => each.id === id)) keep(shelf, { current: id, all })
}

/** Forgets a daemon; when it was current, the first one left is. */
export function removeConnection(shelf: Shelf, id: string): void {
  const { current, all } = readConnections(shelf)
  const left = all.filter((each) => each.id !== id)
  const next = current?.id === id ? left[0]?.id : current?.id
  keep(shelf, { current: next ?? '', all: left })
}

/**
 * Opens `folder` on a kept daemon, which becomes current: the folder is the project open there
 * and the newest one, the one open before it next.
 */
export function openProject(shelf: Shelf, id: string, folder: string): void {
  const kept = readKept(shelf)
  if (kept === null || !kept.all.some((each) => each.id === id)) return
  const all = kept.all.map((each) => {
    if (each.id !== id) return each
    const projects = [...new Set([folder, ...projectsOf(each)])].slice(0, MAX_PROJECTS)
    return { ...each, folder, projects: projects.slice(1) }
  })
  keep(shelf, { current: id, all })
}

/** Where new chats start on a server of this phone: its system's home. */
const LOCAL_FOLDER = '/root'

/** A server this phone runs, as a connection: its port and token come from the app's shell. */
export function localConnection(server: { readonly id: string; readonly name: string }) {
  return { name: server.name, port: 0, token: '', folder: LOCAL_FOLDER, local: server.id }
}

/**
 * Keeps the connections in step with the servers this phone runs: one for each (named as it is),
 * none for a server that is gone. Read only from a list the shell gave, never from a failure.
 */
export function syncLocal(
  shelf: Shelf,
  servers: readonly { readonly id: string; readonly name: string }[],
): void {
  const kept = readKept(shelf)
  const all = kept?.all ?? []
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
    .map((server) => ({ ...localConnection(server), id: newId() }))
  const next = [...left, ...added]
  const changed = next.length !== all.length || next.some((each, at) => each.name !== all[at]?.name)
  if (!changed) return
  const current = next.some((each) => each.id === kept?.current) ? kept?.current : next[0]?.id
  keep(shelf, { current: current ?? '', all: next })
}

/** The servers the phone knows, the one connected now, and what the page does with them. */
export interface Daemons {
  readonly current: Connection
  readonly all: readonly Connection[]
  readonly choose: (id: string) => void
  /** Saves the connected server's form. */
  readonly save: (given: NewConnection) => void
  /** Adds a server from its form and connects to it. */
  readonly create: (given: NewConnection) => void
  /** Forgets the connected server. */
  readonly forget: () => void
  /** The servers this phone runs, when the app can run them; null in a browser. */
  readonly local: Local | null
  /** Makes a server on this phone with these agents and connects to it. */
  readonly createLocal: (agents: readonly AgentKey[]) => Promise<void>
  /** After a server of this phone was removed: its connection goes, and the page starts again. */
  readonly removedLocal: (id: string) => void
}
