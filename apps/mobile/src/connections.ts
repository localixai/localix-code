/**
 * The daemons this phone connects to (the runtime's `connectionsIn`, under the phone's key): the
 * top bar's first crumb switches between them and the setup form adds or edits one. A server this
 * phone runs for itself is one of them too, named by its id in the app's shell (`local`); what an
 * older version kept (one daemon, no list) is read as a list of one.
 */
import type { Connection, Connections, NewConnection, Shelf } from '@localix-code/runtime'
import { connectionsIn, defaultName } from '@localix-code/runtime'

import type { Local } from './local.ts'
import type { AgentKey } from './local-wire.ts'
import { readSettings } from './settings.ts'

export type { Connection, Connections, NewConnection }
export { defaultName }

const KEY = 'localix.mobile.daemons'

const phoneShelf = (shelf: Shelf) =>
  connectionsIn({ shelf, key: KEY, older: () => readSettings(shelf) })

export const readConnections = (shelf: Shelf): Connections => phoneShelf(shelf).read()
export const addConnection = (shelf: Shelf, given: NewConnection): Connection =>
  phoneShelf(shelf).add(given)
export const replaceConnection = (shelf: Shelf, changed: Connection): void =>
  phoneShelf(shelf).replace(changed)
export const chooseConnection = (shelf: Shelf, id: string): void => phoneShelf(shelf).choose(id)
export const removeConnection = (shelf: Shelf, id: string): void => phoneShelf(shelf).remove(id)
export const openProject = (shelf: Shelf, id: string, folder: string): void =>
  phoneShelf(shelf).openProject(id, folder)

/** Where new chats start on a server of this phone: its system's home. */
const LOCAL_FOLDER = '/root'

/** A server this phone runs, as a connection: its port and token come from the app's shell. */
export function localConnection(server: { readonly id: string; readonly name: string }) {
  return { name: server.name, port: 0, token: '', folder: LOCAL_FOLDER, local: server.id }
}

/** Keeps the connections in step with the servers this phone runs. */
export const syncLocal = (
  shelf: Shelf,
  servers: readonly { readonly id: string; readonly name: string }[],
): void => phoneShelf(shelf).syncLocal(servers, localConnection)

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
