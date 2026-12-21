/**
 * The chat client of a host that is a page (the phone's WebView, the browser's side panel): the
 * shared core, run in the page by the runtime's loop, the same one the editor's extension and the
 * app's window run. The page is the core's whole host: the link to localixd over the WebSocket of
 * its loopback port (`daemonPort`, `connectDaemon`), a timer, the one view the screen is, and the
 * files through the daemon (`daemonFiles`). What the core posts to its view goes to the page's
 * store (`@localix-code/ui`), and what the person does comes back from it as intents, answered by
 * the host's own table first. What only an editor has (its diff editors, its status bar) a page
 * leaves out, so the chat offers no control that asks for it, unless it gives the ports that
 * show a change (`ports`: the web's workspace opens them as a tab).
 */
import type { Action, HostMessage, Intent, ViewId } from '@localix-code/contracts'
import type { CoreState, HostEvent } from '@localix-code/core'
import { init, step } from '@localix-code/core'
import type { McpServerAcp, Transport } from '@localix-ai/localixd-sdk'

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
import { folderSetter, NO_FOLDER_GIT, workspaceOf } from './folder-git.ts'
import { ProjectWatch } from '../project-watch.ts'
import type { Toolbox } from '../mcp/protocol.ts'
import { runEffect } from '../registry.ts'
import type { ContextReaders } from '../resolve-draft.ts'
import { daemonPort } from './port.ts'

/** What the host's own answers are given: the core's input, requests to localixd, the folder. */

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

export interface PageClientDeps {
  /** What the core says to the screen, for the page's store. */
  readonly post: (message: HostMessage) => void
  /** A new connection to localixd, or a rejection with words for the person. */
  readonly connect: () => Promise<Transport>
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
  /** The daemon problem's buttons the host does. */
  readonly daemonActions: readonly Action[]
  readonly log: Log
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
  /** Where a change is shown (a turn's diff, its Review all; none: the chat offers neither), and
   *  where a refusal shown to the person is reported (`refused`). */
  readonly ports?: Pick<EffectPorts, 'diff' | 'changes' | 'refused'>
}

export interface PageClient {
  /** What the person did, as an intent from the screen. */
  readonly act: (intent: Intent) => void
  /** Ends the connection; the client is not used again. */
  readonly close: () => Promise<void>
  /** A request of the host's own to localixd (a file tree, the `@` list). */
  readonly request: Request
  /** The project's folder followed through localixd: what changed in its files and its Git. */
  readonly project: ProjectWatch
  /** Another folder chosen (or none), on the same connection: watched, read and started in. */
  readonly setFolder: (folder: string | null) => void
  /** What the host hears of its own network and account, that it has no newer localixd for one
   *  that is too old, and a reason to doubt the connection (`wake`): the core decides what
   *  follows. */
  readonly hostEvent: (
    event: Extract<HostEvent, { kind: 'network' | 'token' | 'newest' | 'wake' }>,
  ) => void
  /** Redirects messages from the core to a newly mounted store when reusing a warm host. */
  readonly rebindPost?: (post: (message: HostMessage) => void) => void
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

/** What is fed before the core runs waits, in order; after, each event goes straight to it. */
function feedQueue() {
  const queued: HostEvent[] = []
  const into: { feed: ((event: HostEvent) => void) | null } = { feed: null }
  const feed = (event: HostEvent): void => {
    if (into.feed === null) queued.push(event)
    else into.feed(event)
  }
  return { queued, into, feed }
}

function bootLoop(
  loop: ReturnType<typeof createLoop<CoreState>>,
  deps: PageClientDeps,
  at: {
    readonly clock: () => number
    readonly answers: HostIntents
    readonly readers: ContextReaders
    readonly first: string | null
    readonly queued: HostEvent[]
  },
): void {
  loop.start(init(null, at.clock()))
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
  if (deps.mcp !== undefined) {
    loop.feed({ kind: 'mcp', servers: [{ type: 'acp', ...deps.mcp.server }] })
  }
  for (const event of at.queued.splice(0)) loop.feed(event)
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
  const daemon = daemonPort({
    feed,
    connect: deps.connect,
    open: (t) => link.open(t),
    ...(deps.chance ? { chance: deps.chance } : {}),
    ...(deps.onExited ? { onExited: deps.onExited } : {}),
  })
  return { link, daemon }
}

export function createPageClient(deps: PageClientDeps): PageClient {
  const { log } = deps
  let post = deps.post
  let closed = false
  const forwardPost = (message: HostMessage): void => {
    if (!closed) post(message)
  }
  const clock = deps.clock ?? Date.now
  const { queued, into, feed: rawFeed } = feedQueue()
  const feed = (event: HostEvent): void => {
    if (!closed) rawFeed(event)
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
    post: (_view, message) => forwardPost(message),
    ...ports(daemonFiles(request, roots)),
    ...deps.ports,
    notify: (level, text) => log[level === 'warning' ? 'warn' : level](text),
    status: () => undefined,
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
  into.feed = (event) => {
    if (!closed) loop.feed(event)
  }
  bootLoop(loop, deps, { clock, answers, readers, first: chosen.get(), queued })
  return {
    act: (intent) => {
      if (!closed) routeIntent(intents, deps.view, intent)
    },
    request,
    project,
    setFolder: folder.set,
    hostEvent: (event) => feed(event),
    rebindPost: (next) => {
      post = next
    },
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
