/**
 * The phone's chat client: the shared core (`@localix-code/core`), run in this page by the
 * runtime's loop, the same one the editor's extension and the app's window run. The page is the
 * core's whole host: the link to localixd over the WebSocket of its loopback port (`daemon.ts`,
 * `socket.ts`), a timer, the one view the screen is, the files through the daemon. What the core
 * posts to its view goes to the page's store (`@localix-code/ui`), and what the person does comes
 * back from it as intents. What only an editor has (its diff editors, its status bar) the phone
 * leaves out, so the chat offers no control that asks for it.
 */
import type { HostMessage, Intent, ViewId } from '@localix-code/contracts'
import { viewId } from '@localix-code/contracts'
import type { CoreState, HostEvent } from '@localix-code/core'
import { init, step } from '@localix-code/core'
import type { Log } from '@localix-code/runtime'
import {
  createLoop,
  DaemonLink,
  describeError,
  effectHandlers,
  hostAbilities,
  intentHandlers,
  routeIntent,
  runEffect,
} from '@localix-code/runtime'
import type { Transport } from '@localix-ai/localixd-sdk'

import { daemonPort } from './daemon.ts'
import { daemonFiles } from './files.ts'
import { phoneIntents, phoneReaders } from './intents.ts'

/** The screen's one view: the phone shows one chat page. */
const SCREEN = viewId('phone') as ViewId

export interface ClientDeps {
  /** What the core says to the screen, for the page's store. */
  readonly post: (message: HostMessage) => void
  /** A new connection to localixd, or a rejection with words for the person. */
  readonly connect: () => Promise<Transport>
  /** The folder new chats start in, in the daemon's own file system. */
  readonly folder: string
  /** The app's version, as `initialize` names this client. */
  readonly version: string
  readonly copy: (text: string) => Promise<void>
  /** Back to the connection's settings. */
  readonly settings: () => void
  readonly log: Log
  readonly clock?: () => number
}

export interface Client {
  /** What the person did, as an intent from the screen. */
  readonly act: (intent: Intent) => void
  /** Ends the connection; the client is not used again. */
  readonly close: () => Promise<void>
  /** A request of the app's own to localixd (the drawer's file tree). */
  readonly request: (method: string, params: unknown) => Promise<unknown>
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

export function createClient(deps: ClientDeps): Client {
  const { log } = deps
  const clock = deps.clock ?? Date.now
  const queued: HostEvent[] = []
  const into: { feed: ((event: HostEvent) => void) | null } = { feed: null }
  const feed = (event: HostEvent): void => {
    if (into.feed === null) queued.push(event)
    else into.feed(event)
  }
  const link = new DaemonLink({
    feed,
    log,
    client: { name: 'localix-code-mobile', title: 'Localix Code', version: deps.version },
    // The chat draws no form or link question yet: localixd asks it none.
    capabilities: {},
  })
  const daemon = daemonPort({ feed, connect: deps.connect, open: (t) => link.open(t) })
  const request = (method: string, params: unknown) => link.request(method, params)
  let due: ReturnType<typeof setTimeout> | undefined
  const handlers = effectHandlers({
    feed,
    daemon,
    link,
    post: (_view, message) => deps.post(message),
    ...daemonFiles(request, () => deps.folder),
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
  const intentDeps = { ...deps, feed, request, folder: () => deps.folder }
  const answers = phoneIntents(intentDeps, SCREEN)
  const intents = intentHandlers(answers, (view, intent) => feed({ kind: 'intent', view, intent }))
  loop.start(init(null, clock()))
  into.feed = (event) => loop.feed(event)
  loop.feed({
    kind: 'host',
    host: hostAbilities({ answers, readers: phoneReaders(log), ports: {} }),
  })
  loop.feed(workspaceOf(deps.folder))
  for (const event of queued.splice(0)) loop.feed(event)
  return {
    act: (intent) => routeIntent(intents, SCREEN, intent),
    request,
    close: async () => {
      clearTimeout(due)
      await daemon.stop()
    },
  }
}
