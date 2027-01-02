/**
 * The tool of this computer's chats, as a server of the page's own over ACP: the window beside each chat.
 * One window of the app serves it to every chat of the machine, one started on a phone too; another page
 * of the app says that it is served there.
 */
import type {
  ChromeParts,
  DaemonWindowParts,
  PageClient,
  Toolbox,
  WindowDocs,
} from '@localix-code/runtime'
import { chromeBrowser, daemonWindow } from '@localix-code/runtime'

export interface MachineWindow {
  readonly docs: WindowDocs
  /** The folder a chat works in (`DaemonWindowParts.folder`), whichever project the window shows. */
  readonly folder: DaemonWindowParts['folder']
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

/** The server each chat declares its window under; the core makes the id the chat's own. On the
 *  machine it is of, the window serves every chat there, one started on a phone too. */
const OWN_SERVER = { name: 'window', serverId: 'window' }
const WINDOW_SERVER = { ...OWN_SERVER, _meta: { 'ai.localix/everyChat': true } }
const NO_TOOLS: Toolbox = {
  instructions: '',
  list: () => [],
  call: (name) => Promise.resolve({ text: `no tool ${name}`, isError: true }),
}

/** The same server, which another window of this app serves. */
export const SERVED_ELSEWHERE = {
  server: { ...OWN_SERVER, _meta: { 'ai.localix/everyChat': false } },
  tools: (): Toolbox => NO_TOOLS,
}

/** The window served to each chat's agent as a server of this client's own over ACP. */
export function windowServer(served: MachineWindow, request: PageClient['request']) {
  const tools = daemonWindow({
    request,
    docs: served.docs,
    folder: served.folder,
    allowed: served.allowed,
    ...(served.picture ? { picture: served.picture } : {}),
    ...(served.hands ? { hands: served.hands } : {}),
    ...(served.chrome ? { chrome: chromeBrowser({ request, access: served.chrome }) } : {}),
  })
  return { server: WINDOW_SERVER, tools }
}
