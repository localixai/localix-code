/**
 * Restart of localixd on its panel: at once with nothing running, else after the ui's one dialog
 * says what it ends. A restart gives a chat's turn half a minute and a terminal's program nothing,
 * on every device that uses the computer, so the one press asks first.
 */
import type { ViewState } from '@localix-code/contracts'

import { Dialog } from '../controls/dialog.tsx'

const count = (of: number, one: string): string[] =>
  of === 0 ? [] : [of === 1 ? `1 ${one}` : `${String(of)} ${one}s`]

/** What a restart ends now, in words: `2 chats and 1 terminal`; null with nothing running. */
export function endedByRestart(
  state: Pick<ViewState, 'sessions'> & { readonly terminals: Pick<ViewState['terminals'], 'list'> },
): string | null {
  const chats = state.sessions.filter((row) => row.turn !== 'idle').length
  const terminals = (state.terminals.list ?? []).filter((one) => one.end === null).length
  const said = [...count(chats, 'chat'), ...count(terminals, 'terminal')]
  return said.length === 0 ? null : said.join(' and ')
}

export function RestartAsk(props: {
  /** What is running (`endedByRestart`); null closes the dialog. */
  readonly ends: string | null
  readonly restart: () => void
  readonly close: () => void
}) {
  return (
    <Dialog
      open={props.ends !== null}
      tone="danger"
      icon="retry"
      title="Restart the Service?"
      detail={`This stops ${props.ends ?? ''} on this computer, for every device.`}
      yes="Restart"
      onYes={() => (props.close(), props.restart())}
      onClose={props.close}
    />
  )
}
