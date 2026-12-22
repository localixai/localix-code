/**
 * The terminal shown alone, in one of its states (`?terminal=<state>`, the fixtures'
 * `terminalIn`): the ui's own `TerminalView` over the whole frame, as the phone draws it, so each
 * state's line under the screen can be looked at. Intents go nowhere. The page's
 * `catalogShot()` answers the picture an agent's screenshot would get of it (`terminalShot`).
 */
import { terminalIn } from '@localix-code/fixtures'
import { TerminalView, terminalShot } from '@localix-code/ui'
import { createRoot } from 'react-dom/client'

import { sized } from './frame.tsx'

export function drawTerminal(root: HTMLElement, state: string, query: URLSearchParams): void {
  sized(query)
  root.className = 'catalog-frame'
  const { shown, entry } = terminalIn(state)
  const id = 'id' in shown.state ? shown.state.id : ''
  Object.assign(window, { catalogShot: () => terminalShot(id) })
  createRoot(root).render(<TerminalView shown={shown} entry={entry} post={() => undefined} />)
}
