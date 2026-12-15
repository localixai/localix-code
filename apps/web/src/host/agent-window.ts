/**
 * The window a Web host serves to its chats' agents (`MachineWindow`): each chat's tabs from the
 * page's documents (`docsWindow`), terminals named as the page names them, a terminal an agent
 * opened listed again so its tab stays, a terminal's picture as the page draws it for a screenshot
 * (`terminalShot`), and Settings › Agents › Agent access read at each call.
 */
import type { Intent } from '@localix-code/contracts'
import type { DocsStore, PageStore } from '@localix-code/ui'
import { docsWindow, preferences, terminalShot } from '@localix-code/ui'

import type { MachineWindow } from './relay-host.ts'

export function agentWindow(
  store: PageStore,
  docs: DocsStore,
  act: (intent: Intent) => void,
): MachineWindow {
  return {
    docs: docsWindow({
      docs,
      terminals: () => store.snapshot().view.terminals.list,
      relist: () => act({ type: 'term.list' }),
    }),
    allowed: () => preferences().agentAccess,
    picture: terminalShot,
  }
}
