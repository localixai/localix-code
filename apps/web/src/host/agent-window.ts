/**
 * The window a Web host serves to its chats' agents (`MachineWindow`): each chat's tabs from the
 * page's documents (`docsWindow`), terminals named as the page names them, a terminal an agent
 * opened listed again so its tab stays, a terminal's picture as the page draws it for a screenshot
 * (`terminalShot`), and Settings › Agents › Agent access read at each call. Where the window has
 * its own pages (the Mac's), each chat's agent drives its page tabs too (`hands/window-hands.ts`),
 * and the person's stop on a page ends what the agent waits on there.
 */
import type { Intent } from '@localix-code/contracts'
import type { DocsStore, PageStore, WebPages } from '@localix-code/ui'
import { docsWindow, preferences, setPageWorkStop, terminalShot } from '@localix-code/ui'

import { windowPages } from './hands/window-hands.ts'
import type { PageProbes } from './platform/tauri-hands.ts'
import type { MachineWindow } from './relay-host.ts'

/** What the window is drawn from: its store, its documents, and how it acts. */
interface Drawn {
  readonly store: PageStore
  readonly docs: DocsStore
  readonly act: (intent: Intent) => void
}

export function agentWindow(
  { store, docs, act }: Drawn,
  own: { readonly pages: WebPages; readonly probes: PageProbes } | null,
): MachineWindow {
  const pages = own === null ? null : windowPages({ docs, ...own })
  if (pages !== null) setPageWorkStop(pages.stop)
  return {
    docs: docsWindow({
      docs,
      terminals: () => store.snapshot().view.terminals.list,
      relist: () => act({ type: 'term.list' }),
    }),
    allowed: () => preferences().agentAccess,
    picture: terminalShot,
    ...(pages === null ? {} : { hands: pages.hands }),
  }
}
