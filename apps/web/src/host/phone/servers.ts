/**
 * The servers of this phone as the page holds them (`PhoneServers`): the list the app's shell keeps,
 * changed by its events (`servers://changed`, `servers://open` an address for the browser), and the
 * shell's commands. `ready` is how the window reaches one: it waits while the server is set up or
 * starts, and gives its port and this app's device token, asked of the shell at that moment and
 * never kept in the page's storage.
 */
import type { PhoneServer, PhoneServers } from '@localix-code/contracts'
import type { ShellCalls } from '../platform/port.ts'

import type { Endpoint } from './server-wire.ts'
import { endpointOf, openedOf, serverOf, serversOf } from './server-wire.ts'

export interface PhoneHost extends PhoneServers {
  /** The running server's endpoint, once it runs; a failure, a stop or its removal says why not. */
  readonly ready: (id: string) => Promise<Endpoint>
}

/** The held list and those who listen to it. */
function box(first: readonly PhoneServer[]) {
  let servers = first
  const listeners = new Set<() => void>()
  const set = (next: readonly PhoneServer[]): void => {
    servers = next
    for (const listener of listeners) listener()
  }
  return {
    get: () => servers,
    set,
    put: (server: PhoneServer): void => {
      const known = servers.some((each) => each.id === server.id)
      set(
        known
          ? servers.map((each) => (each.id === server.id ? server : each))
          : [...servers, server],
      )
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
  }
}
type Box = ReturnType<typeof box>

/** Why a server at rest cannot be reached; null while it runs or is on its way. */
function atRest(server: PhoneServer | undefined): string | null {
  if (server === undefined) return 'This server was removed.'
  if (server.phase === 'failed') return server.why ?? 'The server stopped.'
  return server.phase === 'stopped' ? 'The server is stopped.' : null
}

function waitFor(held: Box, id: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const settled = (): boolean => {
      const server = held.get().find((each) => each.id === id)
      const why = atRest(server)
      if (why !== null) reject(new Error(why))
      else if (server?.phase === 'running') resolve()
      else return false
      return true
    }
    if (settled()) return
    const off = held.subscribe(() => {
      if (settled()) off()
    })
  })
}

/** Reads the list, hears every change from then on, and hands `browse` each address a server's
 *  program asks to open. */
export async function phoneHost(
  shell: ShellCalls,
  browse: (url: string) => void,
): Promise<PhoneHost> {
  const held = box([])
  // Heard before the list is read, so a change between the two is not lost.
  await shell.listen('servers://changed', (payload) => {
    const server = serverOf(payload)
    if (server !== null) held.put(server)
  })
  await shell.listen('servers://open', (payload) => {
    const url = openedOf(payload)
    if (url !== null) browse(url)
  })
  held.set(serversOf(await shell.invoke('list')))
  /** Runs a command that answers with the server as it then is. */
  const act = async (command: string, args: Readonly<Record<string, unknown>>) => {
    const server = serverOf(await shell.invoke(command, args))
    if (server === null) throw new Error('The app gave no answer about the server.')
    held.put(server)
    return server
  }
  const acted = async (command: string, args: Readonly<Record<string, unknown>>) => {
    await act(command, args)
  }
  const bytes = async (command: string, id: string): Promise<number> => {
    const said = await shell.invoke(command, { id })
    return typeof said === 'number' ? said : 0
  }
  return {
    subscribe: held.subscribe,
    snapshot: held.get,
    create: () => act('create', { name: '' }),
    start: (id) => acted('start', { id }),
    stop: async (id) => {
      await shell.invoke('stop', { id })
    },
    repair: (id) => acted('repair', { id }),
    remote: async (id, on) => {
      await shell.invoke('remote', { id, on })
    },
    rename: (id, name) => acted('rename', { id, name }),
    size: (id) => bytes('size', id),
    remove: async (id) => {
      const freed = await bytes('remove', id)
      held.set(held.get().filter((each) => each.id !== id))
      return freed
    },
    ready: async (id) => {
      await waitFor(held, id)
      const found = endpointOf(await shell.invoke('endpoint', { id }))
      if (found === null) throw new Error('The server gave no way in.')
      return found
    },
  }
}
