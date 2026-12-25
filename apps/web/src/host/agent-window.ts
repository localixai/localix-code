/**
 * The window a Web host serves to its chats' agents (`MachineWindow`): each chat's tabs from the
 * page's documents (`docsWindow`), the folder the chat works in, terminals named as the page names
 * them, a terminal an agent opened listed again so its tab stays, a terminal's picture as the page draws it for a screenshot
 * (`terminalShot`), and Settings › Agents › Agent access read at each call. Where the window has
 * its own pages (the Mac's), each chat's agent drives its page tabs too (`hands/window-hands.ts`),
 * and the person's own Chrome beside them while the settings allow it (`browser: "chrome"`),
 * and the person's stop on a page ends what the agent waits on there, until the window lets go
 * of it (`release`, as the window ends; a later window's stop stays).
 */
import type { Intent } from '@localix-code/contracts'
import { sessionId } from '@localix-code/contracts'
import type { DocsStore, FilesPort, PageStore, WebPages } from '@localix-code/ui'
import { docsWindow, preferences, setPageWorkStop, terminalShot } from '@localix-code/ui'

import { windowPages } from './hands/window-hands.ts'
import type { PageProbes } from './platform/port.ts'
import type { MachineWindow } from './relay-host.ts'

/** What the window is drawn from: its store, its documents, and how it acts. */
interface Drawn {
  readonly store: PageStore
  readonly docs: DocsStore
  /** The files of the project in use. */
  readonly files: () => FilesPort
  readonly act: (intent: Intent) => void
}

/** The window served to the agents, and the way to let go of what it set for the page. */
export type AgentWindow = MachineWindow & { readonly release: () => void }

/** What lets go of nothing: a window with no pages set no stop. */
const NOTHING_SET = (): void => undefined

/** The folder chat `chat` works in: its row's, else the chat's own while no row of it has come;
 *  null for one the page does not know. */
function folderOf(store: PageStore, chat: string): string | null {
  const { sessions, open } = store.snapshot().view
  const id = sessionId(chat)
  if (id === null) return null
  const known = sessions.find((row) => row.id === id) ?? open[id]
  return known === undefined || known.cwd === '' ? null : known.cwd
}

export function agentWindow(
  { store, docs, files, act }: Drawn,
  own: { readonly pages: WebPages; readonly probes: PageProbes } | null,
): AgentWindow {
  const pages = own === null ? null : windowPages({ docs, ...own })
  const release = pages === null ? NOTHING_SET : setPageWorkStop(pages.stop)
  return {
    release,
    docs: docsWindow({
      docs,
      files,
      terminals: () => store.snapshot().view.terminals.list,
      relist: () => act({ type: 'term.list' }),
    }),
    folder: (chat) => folderOf(store, chat),
    allowed: () => preferences().agentAccess,
    picture: terminalShot,
    ...(pages === null ? {} : { hands: pages.hands }),
    // The person's own Chrome, reached through the machine's localixd: offered whenever Agent
    // access and Allow Agents to Use Chrome are both on, including on hosts without internal pages.
    chrome: () => ({
      agentAccess: preferences().agentAccess,
      agentChrome: preferences().agentChrome,
    }),
  }
}
