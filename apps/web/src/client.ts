/**
 * The web page's client: the runtime's page client over the loopback port, answering with the
 * shared page intents (`pageIntents`). What the chat shows outside itself (a file, a folder, a
 * chip's terminal or Git, a turn's changes) goes to the workspace as its asks
 * (`workspaceAnswers`, `workspacePorts`). A problem offers Retry and Settings, back to the connection form; the web
 * reads nothing of its own into a prompt.
 */
import type { HostMessage, ViewId, WorkspaceAsk } from '@localix-code/contracts'
import { viewId } from '@localix-code/contracts'
import type { Log, PageClient } from '@localix-code/runtime'
import {
  createPageClient,
  daemonTerminal,
  pageActions,
  pageIntents,
  pageReaders,
  workspaceAnswers,
  workspacePorts,
} from '@localix-code/runtime'
import type { Transport } from '@localix-ai/localixd-sdk'

const VIEW = viewId('web') as ViewId

export interface ClientDeps {
  readonly post: (message: HostMessage) => void
  readonly connect: () => Promise<Transport>
  /** The project new chats start in, on the daemon's machine. */
  readonly folder: string
  readonly version: string
  readonly copy: (text: string) => Promise<void>
  /** Back to the connection form. */
  readonly settings: () => void
  /** What the chat asks of the workspace around it. */
  readonly ask: (ask: WorkspaceAsk) => void
  readonly log: Log
}

export function createClient(deps: ClientDeps): PageClient {
  const actions = { settings: deps.settings }
  return createPageClient({
    post: deps.post,
    connect: deps.connect,
    folder: deps.folder,
    client: { name: 'localix-code-web', title: 'Localix Code', version: deps.version },
    view: VIEW,
    answers: (parts) =>
      pageIntents(
        {
          ...parts,
          post: deps.post,
          copy: deps.copy,
          log: deps.log,
          actions,
          own: () =>
            workspaceAnswers({
              request: parts.request,
              post: deps.post,
              root: deps.folder,
              ask: deps.ask,
              log: deps.log,
            }),
        },
        VIEW,
      ),
    ports: workspacePorts(deps.folder, deps.ask),
    readers: (parts) => pageReaders(deps.log, { terminal: daemonTerminal(parts.request) }),
    daemonActions: pageActions(actions),
    log: deps.log,
  })
}
