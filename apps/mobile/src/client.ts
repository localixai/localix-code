/**
 * The phone's chat client: the runtime's page client (`createPageClient`) with the phone's own
 * answers (`intents.ts`): the `@` list and attachments through localixd, haptics on send, and a
 * problem's buttons that try again or go back to the connection's settings.
 */
import type { HostMessage, ViewId } from '@localix-code/contracts'
import { viewId } from '@localix-code/contracts'
import type { Log, PageClient } from '@localix-code/runtime'
import { createPageClient } from '@localix-code/runtime'
import type { Transport } from '@localix-ai/localixd-sdk'

import { PHONE_DAEMON_ACTIONS, phoneIntents, phoneReaders } from './intents.ts'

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
}

export function createClient(deps: ClientDeps): PageClient {
  return createPageClient({
    post: deps.post,
    connect: deps.connect,
    folder: deps.folder,
    client: { name: 'localix-code-mobile', title: 'Localix Code', version: deps.version },
    view: SCREEN,
    answers: (parts) => phoneIntents({ ...deps, ...parts }, SCREEN),
    readers: () => phoneReaders(deps.log),
    daemonActions: PHONE_DAEMON_ACTIONS,
    log: deps.log,
  })
}
