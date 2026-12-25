/**
 * The chat client of a host that is a page (a browser, the apps' web view, a side panel): the
 * shared core, run in the page by the runtime's loop, the same one the editor's extension and the
 * app's window run. The page is the core's whole host: the link to localixd over the
 * transport its host makes (`daemonPort`), a timer, the one view the screen is, and the
 * files through the daemon (`daemonFiles`). What the core posts to its view goes to the page's
 * store (`@localix-code/ui`), and what the person does comes back from it as intents, answered by
 * the host's own table first. What only an editor has (its diff editors, its status bar) a page
 * leaves out, so the chat offers no control that asks for it, unless it gives the ports that
 * show a change (`ports`: the web's workspace opens them as a tab).
 */
import type { Action, HostMessage, Intent, ViewId } from '@localix-code/contracts'
import type { CoreState, HostEvent } from '@localix-code/core'
import { init, step } from '@localix-code/core'
import type { McpServer, McpServerAcp, Transport } from '@localix-ai/localixd-sdk'

import type { Request } from '../daemon-files.ts'
import { daemonFiles } from '../daemon-files.ts'
import type { EffectPorts } from '../handlers.ts'
import { effectHandlers } from '../handlers.ts'
import { HostNotes } from '../host-notes.ts'
import type { HostIntents } from '../intent-router.ts'
import { hostAbilities, intentHandlers, routeIntent } from '../intent-router.ts'
import { joinedReads } from '../joined-reads.ts'
import { DaemonLink } from '../link.ts'
import type { Log } from '../log.ts'
import { describeError } from '../log.ts'
import { createLoop } from '../loop.ts'
import type { StreamSource } from '../files/link.ts'
import { FileReads } from '../files/reads.ts'
import type { DeviceCalls } from '../devices/devices.ts'
import { devicesOf } from '../devices/devices.ts'
import { folderSetter, NO_FOLDER_GIT, workspaceOf } from './folder-git.ts'
import { ProjectWatch } from '../project-watch.ts'
import type { Toolbox } from '../mcp/protocol.ts'
import { runEffect } from '../registry.ts'
import { steadyClock } from '../steady-clock.ts'
import type { ContextReaders } from '../resolve-draft.ts'
import type { DaemonPort } from './port.ts'
import { daemonPort } from './port.ts'

/** The core's file ports of the daemon's files: a file's text and its replacement. */
const ports = ({ read, write }: ReturnType<typeof daemonFiles>) => ({ read, write })

export interface PageParts {
  readonly feed: (event: HostEvent) => void
  readonly request: Request
  /** The folder chosen now; null while none is (a page that reaches a machine's projects). */
  readonly folder: () => string | null
  /** Hears each connection made; returns how to stop. */
  readonly onConnected?: (listener: () => void) => () => void
}

/** What a host's answers are made from: the client's parts and the one set of chip readers. */
interface AnswerParts extends PageParts {
  readonly readers: ContextReaders
}

interface PageClientParts {
  /** What the core says to the screen, for the page's store. */
  readonly post: (message: HostMessage) => void
  /**
   * The folder new chats start in, in the daemon's own file system. Left out, none is chosen
   * yet: no files are read or watched until `setFolder` names one (never a guess like home).
   */
  readonly folder?: string
  /** How `initialize` names this client. */
  readonly client: { readonly name: string; readonly title: string; readonly version: string }
  /** The screen's one view. */
  readonly view: ViewId
  /** The intents the host answers itself (`HOST_REQUIRED` and the optional ones it does). */
  readonly answers: (parts: AnswerParts) => HostIntents
  /** Where a prompt's chips are read from, by what the client reaches (localixd's terminals). */
  readonly readers: (parts: PageParts) => ContextReaders
  /** The byte streams of the connections the host makes, where they have them. */
  readonly streams?: StreamSource | undefined
  /** The daemon problem's buttons the host does. */
  readonly daemonActions: readonly Action[]
  readonly log: Log
  /** The machine is reached over a network (the relay), not on this computer: hidden, the page
   *  makes no connection to it that nothing holds. */
  readonly far?: boolean
  readonly clock?: () => number
  /** The draw in [0, 1) a reconnection's wait is jittered by; `Math.random` when not given. */
  readonly chance?: () => number
  /** Called right after an active connection's `exited` event has been fed to the core. */
  readonly onExited?: (reason: unknown) => void
  /**
   * Tools this client serves the agent itself: named in each session's `mcpServers` as `server`
   * (`{ type: 'acp' }`), once per chat, the daemon relaying the agent's messages to `tools` of the
   * chat whose agent calls (its id). Each chat is granted its own: `tools` decides what it holds.
   */
  readonly mcp?: { readonly server: McpServerAcp; readonly tools: (chat: string) => Toolbox }
  /** Servers of the host's own that an agent starts or calls by itself (a program on the machine,
   *  an address), named in each session beside `mcp`. */
  readonly servers?: readonly McpServer[]
  /** Where a change is shown (a turn's diff, its Review all; none: the chat offers neither), and
   *  where a refusal shown to the person is reported (`refused`). A host with surfaces of its own
   *  also takes what is told outside the chat (`notify`) and how the chats stand (`status`). */
  readonly ports?: Partial<Pick<EffectPorts, 'diff' | 'changes' | 'refused' | 'notify' | 'status'>>
}

/** How localixd is reached: by a connection the host opens, or by a process it keeps itself. */
type Reached =
  | {
      /** A new connection to localixd, or a rejection with words for the person. */
      readonly connect: () => Promise<Transport>
      /** Makes ready what the next connection starts from (`DaemonDeps.prepare`). */
      readonly prepare?: () => Promise<void>
    }
  | {
      /** The host's own daemon: it tells `feed` how it goes and gives `open` each connection. */
      readonly daemon: (parts: {
        readonly feed: (event: HostEvent) => void
        readonly open: (transport: Transport) => Promise<void>
      }) => DaemonPort
    }

export type PageClientDeps = PageClientParts & Reached

export interface PageClient {
  /** What the person did, as an intent from the screen. */
  readonly act: (intent: Intent) => void
  /** Ends the connection; the client is not used again. */
  readonly close: () => Promise<void>
  /** A request of the host's own to localixd (a file tree, the `@` list). */
  readonly request: Request
  /** The computer's files read as they go, by what each connection has for it. */
  readonly reads: FileReads
  /** The computer's devices with a screen, by what each connection has for them. */
  readonly devices: DeviceCalls
  /** The project's folder followed through localixd: what changed in its files and its Git. */
  readonly project: ProjectWatch
  /** Another folder chosen (or none), on the same connection: watched, read and started in. */
  readonly setFolder: (folder: string | null) => void
  /** What the host hears of its own page and network (`presence.ts`), of what keeps a hidden
   *  page's connection, of its account, and of the localixd it looks for and installs (none found,
   *  none for this system, none newer than one too old, one to try again): the core decides what
   *  follows. */
  readonly hostEvent: (
    event: Extract<
      HostEvent,
      {
        kind:
          | 'presence'
          | 'moved'
          | 'holds'
          | 'token'
          | 'newest'
          | 'missing'
          | 'unsupported'
          | 'retry'
      }
    >,
  ) => void
}

/** The core's one timer: armed for a moment (ms on `clock`), or put away with null. */
function oneTimer(clock: () => number, ring: () => void) {
  let due: ReturnType<typeof setTimeout> | undefined
  return {
    arm: (at: number | null): void => {
      clearTimeout(due)
      if (at !== null) due = setTimeout(ring, Math.max(0, at - clock()))
    },
  }
}

/** The folder chosen now: read, changed (true when it did) and given as the roots to follow. */
function folderOf(start: string | null) {
  let folder = start
  return {
    get: (): string | null => folder,
    set: (next: string | null): boolean => {
      if (next === folder) return false
      folder = next
      return true
    },
    roots: (): readonly string[] => (folder === null ? [] : [folder]),
  }
}

const MAX_SERVED = 64

function rememberServed(served: Map<string, string>, key: string, chat: string): void {
  served.delete(key)
  served.set(key, chat)
  if (served.size > MAX_SERVED) {
    const oldest = served.keys().next().value
    if (oldest !== undefined) served.delete(oldest)
  }
}

/**
 * The tools of the chat a relayed call names: its server id is the one declared for that chat
 * (`<id>/<chat>`), the chat its id or, for one made here, the key it was made under (`served`).
 */
function chatTools(
  mcp: NonNullable<PageClientDeps['mcp']>,
  served: ReadonlyMap<string, string>,
): (serverId: string) => Toolbox {
  const prefix = `${mcp.server.serverId}/`
  return (serverId) => {
    const key = serverId.startsWith(prefix) ? serverId.slice(prefix.length) : serverId
    return mcp.tools(served.get(key) ?? key)
  }
}

function bootLoop(
  loop: ReturnType<typeof createLoop<CoreState>>,
  deps: PageClientDeps,
  at: {
    readonly clock: () => number
    readonly answers: HostIntents
    readonly readers: ContextReaders
    readonly first: string | null
  },
): void {
  loop.start(init(null, at.clock()))
  if (deps.far === true) loop.feed({ kind: 'far' })
  loop.feed({
    kind: 'host',
    host: hostAbilities({
      answers: at.answers,
      readers: at.readers,
      ports: deps.ports ?? {},
      own: { daemon: deps.daemonActions },
    }),
  })
  if (at.first !== null) {
    loop.feed({ kind: 'workspace', workspace: workspaceOf(at.first, NO_FOLDER_GIT) })
  }
  const own: McpServer[] = deps.mcp === undefined ? [] : [{ type: 'acp', ...deps.mcp.server }]
  const servers = [...own, ...(deps.servers ?? [])]
  if (servers.length > 0) loop.feed({ kind: 'mcp', servers })
}

function createLinkStack(
  deps: PageClientDeps,
  feed: (event: HostEvent) => void,
  notes: HostNotes,
  served: Map<string, string>,
) {
  const link = new DaemonLink({
    feed,
    log: deps.log,
    notes,
    client: deps.client,
    ...(deps.mcp === undefined ? {} : { mcp: chatTools(deps.mcp, served) }),
  })
  const open = (transport: Transport): Promise<void> => link.open(transport)
  const daemon =
    'daemon' in deps
      ? deps.daemon({ feed, open })
      : daemonPort({
          feed,
          connect: deps.connect,
          open,
          ...(deps.prepare ? { prepare: deps.prepare } : {}),
          ...(deps.chance ? { chance: deps.chance } : {}),
          ...(deps.onExited ? { onExited: deps.onExited } : {}),
        })
  return { link, daemon }
}

export function createPageClient(deps: PageClientDeps): PageClient {
  const { log } = deps
  let closed = false
  const clock = deps.clock ?? steadyClock()
  const feed = (event: HostEvent): void => {
    if (!closed) loop.feed(event)
  }
  const notes = new HostNotes()
  const served = new Map<string, string>()
  const { link, daemon } = createLinkStack(deps, feed, notes, served)
  // Reads asked at once by readers that know nothing of each other go as one call.
  const request = joinedReads(link.request, notes)
  const chosen = folderOf(deps.folder ?? null)
  const { roots } = chosen
  const project = new ProjectWatch(request, notes, roots, log)
  const due = oneTimer(clock, () => feed({ kind: 'due' }))
  const folder = folderSetter({ request, notes, chosen, feed, follow: () => project.follow() })
  const handlers = effectHandlers({
    feed,
    daemon,
    link,
    post: (_view, message) => {
      if (!closed) deps.post(message)
    },
    ...ports(daemonFiles(request, roots)),
    notify: (level, text) => log[level === 'warning' ? 'warn' : level](text),
    status: () => undefined,
    ...deps.ports,
    served: (key, chat) => rememberServed(served, key, chat),
    persist: () => undefined,
    timer: (at) => due.arm(closed ? null : at),
    folder: folder.set,
    log,
  })
  const loop = createLoop<CoreState>({
    step,
    run: (effect) => runEffect(handlers, effect),
    clock,
    onError: (effect, error) => log.error(`${effect.kind}: ${describeError(error)}`),
  })
  const parts: PageParts = {
    feed,
    request,
    folder: chosen.get,
    onConnected: (listener) => notes.onConnected(listener),
  }
  const readers = deps.readers(parts)
  const answers = deps.answers({ ...parts, readers })
  const intents = intentHandlers(answers, (view, intent) => feed({ kind: 'intent', view, intent }))
  bootLoop(loop, deps, { clock, answers, readers, first: chosen.get() })
  return {
    act: (intent) => {
      if (!closed) routeIntent(intents, deps.view, intent)
    },
    request,
    devices: devicesOf(request, notes, deps.streams ?? null),
    reads: new FileReads(request, deps.streams ?? null, (made) => notes.onConnected(made)),
    project,
    setFolder: folder.set,
    hostEvent: (event) => feed(event),
    close: async () => {
      if (closed) return
      closed = true
      due.arm(null)
      served.clear()
      folder.dispose()
      project.dispose()
      await daemon.dispose()
    },
  }
}
