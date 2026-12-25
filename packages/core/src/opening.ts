/**
 * Whether a chat is open on this connection, and asking for it (`session/resume`; its answer is
 * `open.ts`'s). localixd tells a client only of the chats it opened: what is said to a chat before
 * that, or after its opening was refused, is kept until it is open, and saying something asks for a
 * refused one again.
 */
import type { SessionId } from '@localix-code/contracts'

import { pageFrom } from './page.ts'
import type { Tx } from './tx.ts'
import { call, liveOf, mcpServers, meta, setLive } from './tx.ts'

/** Asks for the chat with its history in the answer; what the chat shows stays until then. */
export function resume(tx: Tx, id: SessionId): void {
  const live = liveOf(tx, id)
  if (!live) return
  const replayFrom = pageFrom(tx, id)
  setLive(tx, id, () => ({ resumed: true, refused: false }))
  meta(tx, id, { open: 'opening' })
  call(
    tx,
    'session/resume',
    { sessionId: id, cwd: live.cwd, mcpServers: mcpServers(tx, id), replayFrom },
    { kind: 'resume', session: id },
  )
}

/** Whether what happens in the chat is told to this client. */
export function isOpen(tx: Tx, id: SessionId): boolean {
  const here = tx.state.view.open[id]?.open === 'live' && liveOf(tx, id)?.refused === false
  return here && tx.state.conn.greeted
}

/** Asks again for a chat whose opening was refused; one open, or being opened, stays as it is. */
export function reopen(tx: Tx, id: SessionId): void {
  if (tx.state.conn.greeted && liveOf(tx, id)?.refused === true) resume(tx, id)
}
