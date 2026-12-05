/**
 * The servers this phone runs for itself, as the page holds them: the list the app's shell keeps,
 * changed by its events (`local://server` a server's phase and install, `local://signin` an
 * agent's sign-in, `local://open` an address for the browser), and the shell's commands to make,
 * start, stop, repair, rename and remove one, add agents, give them a key and sign them in.
 * `ready` is how the chat reaches one: it starts a stopped server, waits while it is set up or
 * starts, and gives its port and this app's token, as a saved connection gives its own.
 */
import type { SignInCommand } from '@localix-code/contracts'
import type { UpdateLayer } from './update-wire.ts'
import type { AgentKey, Catalog, LocalServer, Opened, SignIn } from './local-wire.ts'
import { catalogOf, endpointOf, openedOf, serverOf, serversOf, signInOf } from './local-wire.ts'

/** The app's shell: its commands and its events; a fake in a test. */
export interface Shell {
  readonly invoke: (command: string, args?: Readonly<Record<string, unknown>>) => Promise<unknown>
  readonly listen: (event: string, heard: (payload: unknown) => void) => Promise<() => void>
}

export interface LocalState {
  readonly servers: readonly LocalServer[]
  readonly signIns: Readonly<Record<string, SignIn>>
}

/** Where a running server is reached. */
interface Endpoint {
  readonly port: number
  readonly token: string
}

export interface Local {
  readonly subscribe: (listener: () => void) => () => void
  readonly snapshot: () => LocalState
  /** Reads the list and hears every change from now on. */
  readonly load: () => Promise<void>
  readonly catalog: () => Promise<Catalog | null>
  readonly create: (name: string, agents: readonly AgentKey[]) => Promise<LocalServer | null>
  readonly start: (id: string) => Promise<void>
  readonly stop: (id: string) => Promise<void>
  readonly repair: (id: string) => Promise<void>
  /** Brings an update's `layer` in on server `id`; its steps are told as an install's. */
  readonly update: (id: string, layer: UpdateLayer) => Promise<void>
  readonly rename: (id: string, name: string) => Promise<void>
  readonly addAgents: (id: string, agents: readonly AgentKey[]) => Promise<void>
  /** Removes a server with all it holds; the bytes freed. */
  readonly remove: (id: string) => Promise<number>
  readonly size: (id: string) => Promise<number>
  readonly keys: (id: string) => Promise<readonly string[]>
  readonly setKey: (id: string, name: string, value: string) => Promise<void>
  /** Runs an agent's sign-in program (a terminal way, as localixd names it) in server `id`. */
  readonly signIn: (id: string, way: SignInCommand) => Promise<void>
  readonly answer: (id: string, text: string) => Promise<void>
  readonly endSignIn: (id: string) => Promise<void>
  /** The running server's endpoint, starting it and waiting while it is set up. */
  readonly ready: (id: string) => Promise<Endpoint>
  /** Hears each address a server asks the phone's browser to open. */
  readonly onOpen: (opened: (event: Opened) => void) => void
}

const NONE: LocalState = { servers: [], signIns: {} }

/** The held state and those who listen to it. */
interface Box {
  readonly get: () => LocalState
  readonly set: (next: LocalState) => void
  readonly put: (server: LocalServer) => void
  readonly subscribe: (listener: () => void) => () => void
}

function box(): Box {
  let state = NONE
  const listeners = new Set<() => void>()
  const set = (next: LocalState): void => {
    state = next
    for (const listener of listeners) listener()
  }
  return {
    get: () => state,
    set,
    put: (server) => {
      const known = state.servers.some((each) => each.id === server.id)
      const servers = known
        ? state.servers.map((each) => (each.id === server.id ? server : each))
        : [...state.servers, server]
      set({ ...state, servers })
    },
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}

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
 * The shell's events into the box: servers, sign-ins, and addresses for the browser. A server
 * that comes to rest as stopped was stopped by the person (from the page or its notification;
 * one that dies on its own fails), so the chat leaves it stopped.
 */
async function listenAll(
  shell: Shell,
  held: Box,
  openers: Set<(event: Opened) => void>,
  stopped: Set<string>,
) {
  await shell.listen('local://server', (payload) => {
    const server = serverOf(payload)
    if (server === null) return
    const before = held.get().servers.find((each) => each.id === server.id)
    if (server.phase === 'stopped' && before !== undefined && before.phase !== 'stopped') {
      stopped.add(server.id)
    }
    held.put(server)
  })
  await shell.listen('local://signin', (payload) => {
    const signIn = signInOf(payload)
    const state = held.get()
    if (signIn !== null) held.set({ ...state, signIns: { ...state.signIns, [signIn.id]: signIn } })
  })
  await shell.listen('local://open', (payload) => {
    const opened = openedOf(payload)
    if (opened !== null) for (const open of openers) open(opened)
  })
}

type Commands = Omit<Local, 'subscribe' | 'snapshot' | 'load' | 'ready' | 'onOpen'>

/** The shell's commands, each answer put into the box. */
function commands(shell: Shell, held: Box, stopped: Set<string>): Commands {
  const call = (command: string, args?: Readonly<Record<string, unknown>>) =>
    shell.invoke(command, args)
  const view = async (command: string, args: Readonly<Record<string, unknown>>) => {
    const server = serverOf(await call(command, args))
    if (server !== null) held.put(server)
    return server
  }
  const viewed = async (command: string, args: Readonly<Record<string, unknown>>) => {
    await view(command, args)
  }
  const count = async (command: string, id: string) => {
    const said = await call(command, { id })
    return typeof said === 'number' ? said : 0
  }
  return {
    catalog: async () => catalogOf(await call('local_catalog')),
    create: (name, agents) => view('local_create', { name, agents }),
    start: async (id) => {
      stopped.delete(id)
      await viewed('local_start', { id })
    },
    stop: async (id) => {
      stopped.add(id)
      await call('local_stop', { id })
    },
    repair: (id) => viewed('local_repair', { id }),
    update: (id, layer) => viewed('update_server', { id, layer }),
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
      const names = await call('local_keys', { id })
      return Array.isArray(names) ? names.filter((n): n is string => typeof n === 'string') : []
    },
    setKey: (id, name, value) => viewed('local_set_key', { id, name, value }),
    signIn: async (id, way) => {
      const signIn = signInOf(await call('local_signin', { id, way }))
      const state = held.get()
      if (signIn !== null) held.set({ ...state, signIns: { ...state.signIns, [id]: signIn } })
    },
    answer: async (id, text) => {
      await call('local_signin_answer', { id, text })
    },
    endSignIn: async (id) => {
      await call('local_signin_stop', { id })
      const { [id]: _ended, ...rest } = held.get().signIns
      held.set({ ...held.get(), signIns: rest })
    },
  }
}

export function createLocal(shell: Shell): Local {
  const held = box()
  const openers = new Set<(event: Opened) => void>()
  // The servers the person stopped: the chat does not start them again on its own.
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

/** The app's shell, or null when the page runs alone in a browser (its preview). */
export async function appShell(): Promise<Shell | null> {
  if (!('__TAURI_INTERNALS__' in window)) return null
  const [{ invoke }, { listen }] = await Promise.all([
    import('@tauri-apps/api/core'),
    import('@tauri-apps/api/event'),
  ])
  return {
    invoke: (command, args) => invoke(command, args),
    listen: async (event, heard) => listen(event, ({ payload }) => heard(payload)),
  }
}

/** Megabytes, as a person reads a download's size. */
export const megabytes = (bytes: number): string => `${Math.round(bytes / 1_000_000)} MB`
