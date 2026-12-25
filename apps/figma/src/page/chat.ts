/**
 * The chat of a paired plugin: the shared page client (the runtime's `createPageClient`) over this
 * computer's own port, sealed to the localixd the plugin paired with (in script: Figma's frame is no
 * page a browser calls secure, so it has no WebCrypto), and the page's store. The
 * selection is what the composer offers as context; the file's design is served to the agent as
 * tools. The project, the route and the drafts are kept by Figma, so the plugin opened again comes
 * back to the same chat: closing its window ends no turn, the agents work in localixd.
 */
import type { EndKind, Intent, ViewId } from '@localix-code/contracts'
import { viewId } from '@localix-code/contracts'
import type { PageClient } from '@localix-code/runtime'
import {
  consoleLog,
  createPageClient,
  followPresence,
  pageActions,
  presenceOf,
} from '@localix-code/runtime'
import { answersHere, pairedTransport, scriptCrypto } from '@localix-code/transport-relay'
import type { PageStore } from '@localix-code/ui'
import { createPageStore, savedState } from '@localix-code/ui'

import pkg from '../../package.json'
import type { Kept, KeptPairing, Selection } from '../bridge.ts'
import { figmaServer, figmaTools } from './agent-tools.ts'
import { figmaIntents, figmaReaders, refOf } from './intents.ts'
import { taken } from './kept-pairing.ts'
import type { PluginPort } from './plugin-port.ts'
import { FAILURES } from './words.ts'

/** The page's one view: the chat. */
const VIEW = viewId('figma') as ViewId

export interface Chat {
  readonly store: PageStore
  readonly request: PageClient['request']
  /** The project kept from last time; null when none was chosen. */
  readonly folder: string | null
  /** Works in `folder` from now on: new chats start there. */
  readonly openProject: (folder: string) => void
  /** Hears Open Folder… asked for; returns how to stop. */
  readonly onOpenFolder: (listener: () => void) => () => void
  readonly select: (selection: Selection | null) => void
  readonly close: () => void
}

export interface ChatParts {
  readonly plugin: PluginPort
  readonly address: string
  readonly pairing: KeptPairing
  readonly kept: Kept
  /** Figma lets the plugin draw in this file. */
  readonly draws: boolean
  /** localixd no longer lets this plugin in: it was revoked. */
  readonly refused: () => void
}

/** The ends that say the pairing itself is over, not the connection. */
const OVER: ReadonlySet<unknown> = new Set<EndKind>(['trust'])

const isRefused = (reason: unknown): boolean =>
  typeof reason === 'object' && reason !== null && 'kind' in reason && OVER.has(reason.kind)

export function openChat({ plugin, address, pairing, kept, draws, refused }: ChatParts): Chat {
  const intents: { act: (intent: Intent) => void } = { act: () => undefined }
  const store = createPageStore({
    post: (intent) => intents.act(intent),
    saved: savedState(kept.page),
    save: (page) => plugin.post({ type: 'keep', kept: { page } }),
  })
  const post = store.receive
  const asks = new Set<() => void>()
  const openFolder = (): void => {
    for (const listener of asks) listener()
  }
  const tools = figmaTools(plugin, draws)
  const client = createPageClient({
    post,
    connect: async () => {
      // One of this computer that is not running is said so, with Retry, as an editor's own is; a
      // machine far away would be tried again without a word.
      if (!(await answersHere(address))) throw new Error(FAILURES.unreachable)
      return pairedTransport(scriptCrypto, address, taken(pairing))
    },
    ...(kept.folder === null ? {} : { folder: kept.folder }),
    client: { name: 'localix-code-figma', title: 'Localix Code for Figma', version: pkg.version },
    view: VIEW,
    answers: (parts) =>
      figmaIntents(
        { ...parts, post, log: consoleLog },
        { plugin, openFolder, route: () => store.snapshot().route },
        VIEW,
      ),
    readers: () => figmaReaders(plugin, consoleLog),
    daemonActions: pageActions(),
    log: consoleLog,
    mcp: { server: figmaServer(), tools: () => tools },
    onExited: (reason) => {
      if (isRefused(reason)) refused()
    },
  })
  intents.act = client.act
  const stopPresence = followPresence(window, (moment) => client.hostEvent(presenceOf(moment)))
  client.act({ type: 'ready' })
  return {
    store,
    request: client.request,
    folder: kept.folder,
    openProject: (folder) => {
      client.setFolder(folder)
      store.host.navigate({ kind: 'home' })
      plugin.post({ type: 'keep', kept: { folder } })
    },
    onOpenFolder: (listener) => {
      asks.add(listener)
      return () => asks.delete(listener)
    },
    select: (selection) =>
      post({ type: 'sight', sight: selection === null ? null : refOf(selection) }),
    close: () => {
      stopPresence()
      void client.close()
    },
  }
}
