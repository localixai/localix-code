/**
 * One machine of the account, reached from the page (TERM-118 E5.4): the runtime's page client
 * (`createPageClient`, the phone's and Chrome's) on the transport `connect` makes, through the
 * relay (`relayConnect`) or a daemon's loopback port on this computer. `relayConnect` tries the
 * machine's own port on this computer first when the target names one (localixd `docs/link.md`,
 * "The same stream on this machine"): the same handshake decides whether the machine there is
 * the one meant, and the relay is used when it is not. Each attempt is a new transport, so a new
 * ticket and a new handshake; the account's reach is read at each attempt (a bearer refreshed
 * meanwhile, or the session service's asks), and the account is told while each socket is open
 * (`opened`). What follows an end is the core's
 * (`recovery.ts`): this file decides nothing about retries. No folder is chosen unless the host
 * shows a project as a workspace (`workspace`): the machine's projects come from the machine.
 * Files of the device the page runs on are attached through the machine's localixd
 * (`attachAnswers`). Each chat's agent is served the window beside it (`window`, as a server of
 * this client's own over ACP), where the host gives one.
 */
import { type HostMessage, type ViewId, viewId, type WorkspaceAsk } from '@localix-code/contracts'
import type { ChromeParts, DaemonWindowParts, Log } from '@localix-code/runtime'
import type { PageActions, PageClient, WindowDocs } from '@localix-code/runtime'
import {
  attachAnswers,
  createPageClient,
  cardReader,
  chromeBrowser,
  daemonTerminal,
  daemonWindow,
  pageActions,
  pageIntents,
  pageReaders,
  workspaceAnswers,
  workspacePorts,
} from '@localix-code/runtime'
import type { Crypto, Ports, Reach, Scope } from '@localix-code/transport-relay'
import { relayTransport, webCrypto } from '@localix-code/transport-relay'
import type { DocsStore, WebPages } from '@localix-code/ui'

import type { PageReading } from './page-reader.ts'
import { pageList, pageReader } from './page-reader.ts'
import { tellRefused } from './page-errors.ts'
import { hearLeaving, outgoing } from './outgoing.ts'
import { pickFiles } from '@localix-code/ui/pick-files'

/** The SDK's transport, as the relay's and the loopback port's both are. */
type Transport = ReturnType<typeof relayTransport>

/** The page's one view of a machine. */
const VIEW = viewId('machine') as ViewId

/** Which machine, as which account's device, and how its relay is reached as it is now. */
export interface MachineTarget {
  readonly reach: () => Reach
  readonly scope: Scope
  readonly machine: string
  /** This computer's own port to try before the relay (`LOCAL_ADDRESS`), or none. */
  readonly local: string | null
  /** Told that a socket opened, until the returned call (`SignedIn.opened`); none, not told. */
  readonly opened?: () => (how?: 'auth' | 'quiet') => void
  /** The machine admits every device of its account (TERM-150): the Noise key the relay's list
   *  of computers gives it; none, it admits by the log. */
  readonly byAccount?: { readonly noise: string }
  /** The machine's ports the next connection carries (`far-ports.ts`); none, it carries none. */
  readonly ports?: () => Ports
  /** Told as each connection ends (the account's computers are read again then); none, not told. */
  readonly ended?: () => void
}

/** Maximum wait for a connection to recover after a mobile OS file picker backgrounds the tab. */
const ATTACH_RECONNECT_DEADLINE_MS = 8_000

/** Whether a request failure came from a lost transport rather than a daemon RPC refusal. */
const isDisconnectError = (error: unknown): boolean =>
  !(error instanceof Error && error.name === 'RpcError')

function retryAttachRequest(
  request: PageClient['request'],
  onConnected: ((listener: () => void) => () => void) | undefined,
  wake: () => void,
): PageClient['request'] {
  return async (method, ...args) => {
    try {
      return await request(method, ...args)
    } catch (error) {
      if (!onConnected || !isDisconnectError(error)) throw error
      wake()
      await new Promise<void>((resolve, reject) => {
        const limit = setTimeout(() => {
          stop()
          reject(error)
        }, ATTACH_RECONNECT_DEADLINE_MS)
        const stop = onConnected(() => {
          clearTimeout(limit)
          stop()
          resolve()
        })
      })
      return request(method, ...args)
    }
  }
}

/** Told of nothing: a socket opened where the account keeps none alive. */
const quiet = () => () => undefined

const AUTH_END: Readonly<Record<string, boolean>> = { authentication: true }

/** Post-exit callbacks run deterministically right after `daemonPort` feeds `exited` to core. */
const afterExit = new WeakMap<Transport, (reason: unknown, disposed?: boolean) => void>()

/** Tells a transport made by `told` that it ended, for `reason`, or was let go (`disposed`). */
export const endTold = (transport: Transport, reason: unknown, disposed = false): void =>
  afterExit.get(transport)?.(reason, disposed)

const isAuthEnd = (reason: unknown): boolean => {
  if (typeof reason !== 'object' || reason === null || !('kind' in reason)) return false
  const value = (reason as { readonly kind: unknown }).kind
  return typeof value === 'string' && AUTH_END[value] === true
}

/** `transport`, the account told while it is open: from its first message to its end, and the
 *  host told of the end once `daemonPort` has delivered `exited` to the core. */
export function told(
  transport: Transport,
  opened: () => (how?: 'auth' | 'quiet') => void,
  ended: () => void,
): Transport {
  let release: ((how?: 'auth' | 'quiet') => void) | null = null
  let used = false
  let settled = false
  const finish = (reason: unknown, disposed = false): void => {
    if (settled) return
    settled = true
    const how = disposed ? 'quiet' : isAuthEnd(reason) ? 'auth' : undefined
    // Refused for its token before a word was sent (the ticket asked with a token the relay no
    // longer takes): the account is still told, so it asks for a fresh token, and the connection
    // that waits for one is made again; else it would wait for a token nobody asks for.
    if (release === null && how === 'auth') release = opened()
    release?.(how)
    release = null
    if (!disposed) ended()
  }
  const wrapped: Transport = {
    start: (listener) => transport.start(listener),
    send: (text) => {
      if (!used) {
        used = true
        release = opened()
      }
      transport.send(text)
    },
    close: () => transport.close(),
  }
  afterExit.set(wrapped, finish)
  return wrapped
}

/**
 * The way to a machine through the relay: each attempt a new transport, so a new ticket and a
 * new handshake, with the account's reach as it is at that moment.
 */
export function relayConnect(
  target: MachineTarget,
  crypto: Crypto = webCrypto,
): () => Promise<Transport> {
  return () => {
    const { leaving, on } = outgoing()
    const transport = relayTransport(crypto, {
      leaving,
      reach: target.reach(),
      scope: target.scope,
      machine: target.machine,
      local: target.local,
      ...(target.byAccount ? { byAccount: target.byAccount } : {}),
      ...(target.ports ? { ports: target.ports() } : {}),
    })
    const { opened, ended } = target
    return Promise.resolve(
      on(
        opened || ended ? told(transport, opened ?? quiet, ended ?? (() => undefined)) : transport,
      ),
    )
  }
}

export interface MachineHostDeps {
  /**
   * A new connection to the machine for each attempt: through the relay (`relayConnect`), or a
   * daemon's loopback port on this computer (the runtime's `connectDaemon`).
   */
  readonly connect: () => Promise<Transport>
  /** What the core says to the screen. */
  readonly post: (message: HostMessage) => void
  readonly copy: (text: string) => Promise<void>
  readonly version: string
  readonly log: Log
  /**
   * A project of the machine shown as a workspace around the chat: new chats start in its
   * folder, and what the chat shows outside itself (a file, a folder, a chip's terminal or Git, a
   * turn's changes) is asked of the workspace. Left out, no folder is chosen.
   */
  readonly workspace?: MachineWorkspace
  /** A file was not attached (said over the composer): a phone also plays the error's touch. */
  readonly missed?: () => void
  /** Opens the window's folder browser (a new chat's Open Folder… with no project open). */
  readonly openFolder?: () => void
  /** The problem's actions this host does beyond Retry (a phone's Install brings its server a
   *  newer localixd); none, Retry alone. */
  readonly actions?: PageActions
  /**
   * The window served to the agent of each chat as its own `window` tool (`agent-window.ts`):
   * that chat's tabs, terminals on the machine; none where the host serves none.
   */
  readonly window?: MachineWindow
  /** The window's own pages (the Mac's in-app browser) and the documents that hold their tabs,
   *  read for a page chip as a message goes and listed for `@ › Pages`; none where a link opens
   *  outside. */
  readonly pages?: { readonly live: WebPages; readonly docs: Pick<DocsStore, 'every'> }
  /** What the agents' hands add to a page as a message reads it (its selection, their access);
   *  none where they have no hands in the window's pages. */
  readonly pageReading?: PageReading
}

export interface MachineWindow {
  readonly docs: WindowDocs
  /** Settings › Agents › Agent access, read at each call. */
  readonly allowed: () => boolean
  /** A terminal's picture as the page draws it, for a screenshot (`DaemonWindowParts.picture`). */
  readonly picture?: DaemonWindowParts['picture']
  /** The window's own pages a chat's agent drives (`DaemonWindowParts.hands`), where it has them. */
  readonly hands?: DaemonWindowParts['hands']
  /** The person's settings that offer their own Chrome to the agents (`chromeBrowser`), read at
   *  each call; absent where the window offers no Chrome (its machine is not this computer). */
  readonly chrome?: ChromeParts['access']
}

/** A request passed on as it came, to the client made below. */
type Forward = (method: string, params: unknown) => Promise<unknown>

/** The server each chat declares its window under; the core makes the id the chat's own. On the
 *  machine it is of, the window serves every chat there, one started on a phone too. */
const WINDOW_SERVER = {
  name: 'window',
  serverId: 'window',
  _meta: { 'ai.localix/everyChat': true },
}

interface MachineWorkspace {
  readonly folder: string
  readonly ask: (ask: WorkspaceAsk) => void
}

/** The window served to each chat's agent as a server of this client's own over ACP. */
function windowServer(
  served: MachineWindow,
  request: PageClient['request'],
  folder: () => string | null,
) {
  return {
    server: WINDOW_SERVER,
    tools: daemonWindow({
      request,
      docs: served.docs,
      folder,
      allowed: served.allowed,
      ...(served.picture ? { picture: served.picture } : {}),
      ...(served.hands ? { hands: served.hands } : {}),
      ...(served.chrome ? { chrome: chromeBrowser({ request, access: served.chrome }) } : {}),
    }),
  }
}

function machineReaders(deps: MachineHostDeps, request: PageClient['request']) {
  const { log, workspace: work } = deps
  if (!work) return { log: (text: string) => log.debug(text) }
  return pageReaders(log, {
    terminal: daemonTerminal(request),
    card: cardReader(request),
    ...(deps.pages
      ? {
          page: pageReader(deps.pages.live, deps.pages.docs, deps.pageReading ?? null),
          pages: pageList(deps.pages.live, deps.pages.docs),
        }
      : {}),
  })
}

type AnswerParts = Parameters<Parameters<typeof createPageClient>[0]['answers']>[0]

function machineAnswers(
  deps: MachineHostDeps,
  parts: AnswerParts & { readonly live: () => Transport | null },
  forwardPost: (message: HostMessage) => void,
  folder: () => string | null,
) {
  const { log, workspace: work } = deps
  return pageIntents(
    {
      ...parts,
      post: forwardPost,
      copy: deps.copy,
      log,
      ...(deps.actions ? { actions: deps.actions } : {}),
      readers: parts.readers,
      own: () => ({
        ...(deps.openFolder ? { 'folder.open': deps.openFolder } : {}),
        ...attachAnswers({
          request: retryAttachRequest(parts.request, parts.onConnected, () =>
            parts.feed({ kind: 'wake' }),
          ),
          post: forwardPost,
          log,
          pick: pickFiles,
          leaving: (hear) => hearLeaving(parts.live(), hear),
          said: (text) => {
            forwardPost({ type: 'said', text })
            deps.missed?.()
          },
        }),
        ...(work
          ? workspaceAnswers({
              request: parts.request,
              post: forwardPost,
              root: () => folder() ?? work.folder,
              ask: work.ask,
              log,
            })
          : {}),
      }),
    },
    VIEW,
  )
}

/** A machine's client a window may take over: what its core says goes to another store from then
 *  on, as a warm host is shown again. */
export interface MachineClient extends PageClient {
  readonly rebindPost: (post: (message: HostMessage) => void) => void
}

export function machineHost(deps: MachineHostDeps): MachineClient {
  const { log } = deps
  let post = deps.post
  const forwardPost = (message: HostMessage): void => post(message)
  const work = deps.workspace
  const served = deps.window
  let liveFolder: string | null = work?.folder ?? null
  let activeTransport: Transport | null = null
  const connect = async (): Promise<Transport> => {
    const transport = await deps.connect()
    activeTransport = transport
    return transport
  }
  const onExited = (reason: unknown): void => {
    const ended = activeTransport
    activeTransport = null
    if (ended !== null) endTold(ended, reason)
  }
  // The client's requests, once it is made: a call comes only after it is.
  const forwarded = ((method: string, params: unknown) =>
    (client.request as Forward)(method, params)) as unknown as PageClient['request']
  const client: PageClient = createPageClient({
    post: forwardPost,
    connect,
    onExited,
    client: { name: 'localix-web', title: 'Localix Code', version: deps.version },
    view: VIEW,
    ...(work ? { folder: work.folder } : {}),
    // A refusal shown to the person is told to the page's report by its method and code alone.
    ports: {
      ...(work ? workspacePorts(() => liveFolder ?? work.folder, work.ask) : {}),
      refused: tellRefused,
    },
    answers: (parts) =>
      machineAnswers(
        deps,
        { ...parts, live: () => activeTransport },
        forwardPost,
        () => liveFolder,
      ),
    readers: (parts) => machineReaders(deps, parts.request),
    daemonActions: pageActions(deps.actions),
    log,
    ...(served === undefined ? {} : { mcp: windowServer(served, forwarded, () => liveFolder) }),
  })
  return {
    ...client,
    rebindPost: (next) => {
      post = next
    },
    setFolder: (folder) => {
      liveFolder = folder
      client.setFolder(folder)
    },
    close: async () => {
      const active = activeTransport
      activeTransport = null
      if (active !== null) endTold(active, null, true)
      await client.close()
    },
  }
}
