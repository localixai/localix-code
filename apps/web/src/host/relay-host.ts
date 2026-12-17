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
import type { HostMessage, ViewId, WorkspaceAsk } from '@localix-code/contracts'
import { viewId } from '@localix-code/contracts'
import type { Log, PageActions, PageClient } from '@localix-code/runtime'
import type { ChromeParts, DaemonWindowParts, WindowDocs } from '@localix-code/runtime'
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
import type { Crypto, Reach, Scope } from '@localix-code/transport-relay'
import { relayTransport, webCrypto } from '@localix-code/transport-relay'
import type { DocsStore, WebPages } from '@localix-code/ui'

import type { PageReading } from './page-reader.ts'
import { pageList, pageReader } from './page-reader.ts'
import { tellRefused } from './page-errors.ts'
import { pickFiles } from './pick-files.ts'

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
  readonly opened?: () => () => void
  /** The machine admits every device of its account (TERM-150): the Noise key the relay's list
   *  of computers gives it; none, it admits by the log. */
  readonly byAccount?: { readonly noise: string }
  /** Told as each connection ends (the account's computers are read again then); none, not told. */
  readonly ended?: () => void
}

/** Maximum wait for a connection to recover after a mobile OS file picker backgrounds the tab. */
const ATTACH_RECONNECT_DEADLINE_MS = 8_000

function retryAttachRequest(
  request: PageClient['request'],
  onConnected: ((listener: () => void) => () => void) | undefined,
  wake: () => void,
): PageClient['request'] {
  return async (method, ...args) => {
    try {
      return await request(method, ...args)
    } catch (error) {
      if (!onConnected) throw error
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

/** `transport`, the account told while it is open: from its first message to its end, and the
 *  host told of the end. */
function told(transport: Transport, opened: () => () => void, ended: () => void): Transport {
  let release: (() => void) | null = null
  let used = false
  const done = () => {
    release?.()
    release = null
  }
  return {
    start: (listener) =>
      transport.start({
        ...listener,
        end: (reason) => {
          listener.end(reason)
          // Release the socket's hold after `daemonPort` has delivered `exited` (`opened.done`), so
          // a deadline lapse's `token` arrives once the core stands in `awaiting: 'token'`.
          void Promise.resolve()
            .then(() => undefined)
            .then(() => undefined)
            .then(() => undefined)
            .then(() => {
              done()
              ended()
            })
        },
      }),
    send: (text) => {
      if (!used) {
        used = true
        release = opened()
      }
      transport.send(text)
    },
    close: () => transport.close(),
  }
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
    const transport = relayTransport(crypto, {
      reach: target.reach(),
      scope: target.scope,
      machine: target.machine,
      local: target.local,
      ...(target.byAccount ? { byAccount: target.byAccount } : {}),
    })
    const { opened, ended } = target
    return Promise.resolve(
      opened || ended ? told(transport, opened ?? quiet, ended ?? (() => undefined)) : transport,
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
  /**
   * Sign Out in the page: the person leaves this browser. The machine's own Localix Account is
   * never signed out from the web, since the machine reaches the web through it: signed out, it
   * would drop off the relay and the page with it.
   */
  readonly signOut: () => void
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

/** The server each chat declares its window under; the core makes the id the chat's own. */
const WINDOW_SERVER = { name: 'window', serverId: 'window' }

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

export function machineHost(deps: MachineHostDeps): PageClient {
  const { log } = deps
  let post = deps.post
  const forwardPost = (message: HostMessage): void => post(message)
  const work = deps.workspace
  const served = deps.window
  let liveFolder: string | null = work?.folder ?? null
  // The client's requests, once it is made: a call comes only after it is.
  const forwarded = ((method: string, params: unknown) =>
    (client.request as Forward)(method, params)) as unknown as PageClient['request']
  const client: PageClient = createPageClient({
    post: forwardPost,
    connect: deps.connect,
    client: { name: 'localix-web', title: 'Localix', version: deps.version },
    view: VIEW,
    ...(work ? { folder: work.folder } : {}),
    // A refusal shown to the person is told to the page's report by its method and code alone.
    ports: {
      ...(work ? workspacePorts(() => liveFolder ?? work.folder, work.ask) : {}),
      refused: tellRefused,
    },
    answers: (parts) =>
      pageIntents(
        {
          ...parts,
          post: forwardPost,
          copy: deps.copy,
          log,
          ...(deps.actions ? { actions: deps.actions } : {}),
          // The client's one set of readers: a chip the composer offers is one the message reads.
          readers: parts.readers,
          own: () => ({
            'account.signout': () => deps.signOut(),
            ...(deps.openFolder ? { 'folder.open': deps.openFolder } : {}),
            // Files of this device, picked with its own chooser, reach the machine's localixd.
            // On mobile browsers the OS file picker backgrounds the tab briefly; retry once it wakes.
            ...attachAnswers({
              request: retryAttachRequest(parts.request, parts.onConnected, () =>
                parts.feed({ kind: 'wake' }),
              ),
              post: forwardPost,
              log,
              pick: pickFiles,
              said: (text) => {
                forwardPost({ type: 'said', text })
                deps.missed?.()
              },
            }),
            ...(work
              ? workspaceAnswers({
                  request: parts.request,
                  post: forwardPost,
                  root: () => liveFolder ?? work.folder,
                  ask: work.ask,
                  log,
                })
              : {}),
          }),
        },
        VIEW,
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
      client.rebindPost?.(next)
    },
    setFolder: (folder) => {
      liveFolder = folder
      client.setFolder(folder)
    },
  }
}
