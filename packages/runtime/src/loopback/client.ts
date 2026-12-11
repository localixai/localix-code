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
import type { McpServer, Transport } from '@localix-ai/localixd-sdk'

import type { Request } from '../daemon-files.ts'
import { daemonFiles } from '../daemon-files.ts'
import type { EffectPorts } from '../handlers.ts'
import { effectHandlers } from '../handlers.ts'
import { HostNotes } from '../host-notes.ts'
import type { HostIntents } from '../intent-router.ts'
import { hostAbilities, intentHandlers, routeIntent } from '../intent-router.ts'
import { DaemonLink } from '../link.ts'
import type { Log } from '../log.ts'
import { describeError } from '../log.ts'
import { createLoop } from '../loop.ts'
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
  readonly folder: () => string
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
  /** The folder new chats start in, in the daemon's own file system. */
  readonly folder: string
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
  /**
   * Tools this client serves the agent itself: named in every session's `mcpServers` as `server`
   * (`{ type: 'acp' }`), the daemon relaying the agent's messages to `tools`.
   */
  readonly mcp?: { readonly server: McpServer; readonly tools: Toolbox }
  /** Where a change is shown (a turn's diff, its Review all); none: the chat offers neither. */
  readonly ports?: Pick<EffectPorts, 'diff' | 'changes'>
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
}

/** The folder as the core's workspace: the one folder new chats start in, no Git read. */
const workspaceOf = (folder: string): HostEvent => ({
  kind: 'workspace',
  workspace: {
    folders: [{ name: folder.split('/').findLast(Boolean) ?? folder, path: folder }],
    problems: { errors: 0, warnings: 0 },
    changes: 0,
    git: null,
  },
})

export function createPageClient(deps: PageClientDeps): PageClient {
  const { log } = deps
  const clock = deps.clock ?? Date.now
  const queued: HostEvent[] = []
  const into: { feed: ((event: HostEvent) => void) | null } = { feed: null }
  const feed = (event: HostEvent): void => {
    if (into.feed === null) queued.push(event)
    else into.feed(event)
  }
  const notes = new HostNotes()
  const link = new DaemonLink({
    feed,
    log,
    notes,
    client: deps.client,
    ...(deps.mcp === undefined ? {} : { mcp: deps.mcp.tools }),
  })
  const daemon = daemonPort({ feed, connect: deps.connect, open: (t) => link.open(t) })
  const request = link.request
  const project = new ProjectWatch(request, notes, () => [deps.folder], log)
  let due: ReturnType<typeof setTimeout> | undefined
  const handlers = effectHandlers({
    feed,
    daemon,
    link,
    post: (_view, message) => deps.post(message),
    ...ports(daemonFiles(request, () => [deps.folder])),
    ...deps.ports,
    notify: (level, text) => log[level === 'warning' ? 'warn' : level](text),
    status: () => undefined,
    persist: () => undefined,
    timer: (at) => {
      clearTimeout(due)
      if (at !== null) due = setTimeout(() => feed({ kind: 'due' }), Math.max(0, at - clock()))
    },
    log,
  })
  const loop = createLoop<CoreState>({
    step,
    run: (effect) => runEffect(handlers, effect),
    clock,
    onError: (effect, error) => log.error(`${effect.kind}: ${describeError(error)}`),
  })
  const parts: PageParts = { feed, request, folder: () => deps.folder }
  // One set of readers: what the host says it can read is what a message's chips are read by.
  const readers = deps.readers(parts)
  const answers = deps.answers({ ...parts, readers })
  const intents = intentHandlers(answers, (view, intent) => feed({ kind: 'intent', view, intent }))
  loop.start(init(null, clock()))
  into.feed = (event) => loop.feed(event)
  loop.feed({
    kind: 'host',
    host: hostAbilities({
      answers,
      readers,
      ports: deps.ports ?? {},
      own: { daemon: deps.daemonActions },
    }),
  })
  loop.feed(workspaceOf(deps.folder))
  if (deps.mcp !== undefined) loop.feed({ kind: 'mcp', servers: [deps.mcp.server] })
  for (const event of queued.splice(0)) loop.feed(event)
  return {
    act: (intent) => routeIntent(intents, deps.view, intent),
    request,
    project,
    close: async () => {
      clearTimeout(due)
      project.dispose()
      await daemon.stop()
    },
  }
}
