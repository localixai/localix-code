/**
 * The servers this phone runs for itself, as the page holds them (`PhoneServers`): the list the
 * app's shell keeps, changed by its events (`local://server` a server's phase and install,
 * `local://open` an address for the browser), and the shell's commands to make, start, stop,
 * repair, update, rename and remove one, add agents and give them a key. `ready` is how a chat
 * reaches one: it starts a stopped server (unless the person stopped it), waits while it is set up
 * or starts, and gives its port and this app's device token, asked of the shell at that moment and
 * never kept in the page's storage.
 */
import type {
  PhoneOpened,
  PhoneServer,
  PhoneServers,
  PhoneServersState,
} from '@localix-code/contracts'

import { catalogOf, endpointOf, openedOf, serverOf, serversOf } from './wire.ts'

/** The app's shell, for the servers: the phone plugin's commands and events; a fake in a test. */
export interface ServersShell {
  readonly invoke: (command: string, args?: Readonly<Record<string, unknown>>) => Promise<unknown>
  readonly listen: (event: string, heard: (payload: unknown) => void) => Promise<() => void>
}

/** Where a running server is reached: its loopback port and this app's device token for it. */
interface Endpoint {
  readonly port: number
  readonly token: string
}

export interface PhoneHost extends PhoneServers {
  /** Reads the list and hears every change from now on. */
  readonly load: () => Promise<void>
  /** The running server's endpoint, starting it and waiting while it is set up. */
  readonly ready: (id: string) => Promise<Endpoint>
  /** Hears each address a server asks the phone's browser to open. */
  readonly onOpen: (opened: (event: PhoneOpened) => void) => void
}

const NONE: PhoneServersState = { servers: [] }

/** The held state and those who listen to it. */
function box() {
  let state = NONE
  const listeners = new Set<() => void>()
  const set = (next: PhoneServersState): void => {
    state = next
    for (const listener of listeners) listener()
  }
  return {
    get: () => state,
    set,
    put: (server: PhoneServer) => {
      const known = state.servers.some((each) => each.id === server.id)
      const servers = known
        ? state.servers.map((each) => (each.id === server.id ? server : each))
        : [...state.servers, server]
      set({ ...state, servers })
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}
type Box = ReturnType<typeof box>

/**
 * Waits until server `id` runs, then asks its endpoint; a failure or removal says why. A server
 * the person stopped is waited for quietly: it is no fault, and their Start brings the chat in.
 */
function waitFor(held: Box, id: string, endpoint: () => Promise<Endpoint>): Promise<Endpoint> {
  return new Promise((resolve, reject) => {
    const check = (): boolean => {
      const server = held.get().servers.find((each) => each.id === id)
      if (server === undefined) reject(new Error('This server was removed.'))
      else if (server.phase === 'running') endpoint().then(resolve, reject)
      else if (server.phase === 'failed') reject(new Error(server.why ?? 'The server failed.'))
      else return false
      return true
    }
    if (check()) return
    const off = held.subscribe(() => {
      if (check()) off()
    })
  })
}

/**
 * The shell's events into the box. A server that comes to rest as stopped was stopped by the
 * person (from the page or its notification; one that dies on its own fails), so a chat leaves
 * it stopped.
 */
async function listenAll(
  shell: ServersShell,
  held: Box,
  openers: Set<(event: PhoneOpened) => void>,
  stopped: Set<string>,
): Promise<void> {
  await shell.listen('local://server', (payload) => {
    const server = serverOf(payload)
    if (server === null) return
    const before = held.get().servers.find((each) => each.id === server.id)
    if (server.phase === 'stopped' && before !== undefined && before.phase !== 'stopped') {
      stopped.add(server.id)
    }
    held.put(server)
  })
  await shell.listen('local://open', (payload) => {
    const opened = openedOf(payload)
    if (opened !== null) for (const open of openers) open(opened)
  })
}

type Commands = Omit<PhoneServers, 'subscribe' | 'snapshot'>

/** The shell's commands, each answer put into the box. */
function commands(shell: ServersShell, held: Box, stopped: Set<string>): Commands {
  const view = async (command: string, args: Readonly<Record<string, unknown>>) => {
    const server = serverOf(await shell.invoke(command, args))
    if (server !== null) held.put(server)
    return server
  }
  const viewed = async (command: string, args: Readonly<Record<string, unknown>>) => {
    await view(command, args)
  }
  const count = async (command: string, id: string) => {
    const said = await shell.invoke(command, { id })
    return typeof said === 'number' ? said : 0
  }
  return {
    catalog: async () => catalogOf(await shell.invoke('local_catalog')),
    create: (name, agents) => view('local_create', { name, agents }),
    start: async (id) => {
      stopped.delete(id)
      await viewed('local_start', { id })
    },
    stop: async (id) => {
      stopped.add(id)
      await shell.invoke('local_stop', { id })
    },
    repair: (id) => viewed('local_repair', { id }),
    update: (id, layer) => viewed('local_update', { id, layer }),
    rename: (id, name) => viewed('local_rename', { id, name }),
    addAgents: (id, agents) => viewed('local_add_agents', { id, agents }),
    remove: async (id) => {
      const freed = await count('local_remove', id)
      const state = held.get()
      held.set({ ...state, servers: state.servers.filter((each) => each.id !== id) })
      return freed
    },
    size: (id) => count('local_size', id),
    keys: async (id) => {
      const names = await shell.invoke('local_keys', { id })
      return Array.isArray(names) ? names.filter((n): n is string => typeof n === 'string') : []
    },
    setKey: (id, name, value) => viewed('local_set_key', { id, name, value }),
  }
}

export function createPhoneHost(shell: ServersShell): PhoneHost {
  const held = box()
  const openers = new Set<(event: PhoneOpened) => void>()
  // The servers the person stopped: a chat does not start them again on its own.
  const stopped = new Set<string>()
  const act = commands(shell, held, stopped)
  const endpoint = async (id: string): Promise<Endpoint> => {
    const found = endpointOf(await shell.invoke('local_endpoint', { id }))
    if (found === null) throw new Error('The server gave no way in.')
    return found
  }
  return {
    ...act,
    subscribe: held.subscribe,
    snapshot: held.get,
    load: async () => {
      await listenAll(shell, held, openers, stopped)
      held.set({ ...held.get(), servers: serversOf(await shell.invoke('local_servers')) })
    },
    ready: async (id) => {
      const server = held.get().servers.find((each) => each.id === id)
      if (server?.phase === 'stopped' && !stopped.has(id)) await act.start(id)
      return waitFor(held, id, () => endpoint(id))
    },
    onOpen: (opened) => {
      openers.add(opened)
    },
  }
}
