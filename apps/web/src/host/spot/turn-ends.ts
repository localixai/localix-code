/**
 * Whether the turn a program was begun in has ended since: the person has stopped it, or it is over, and nothing more is done for it. Every
 * chat of the machine is told of in its list, and only some are open in this page, whose turns are told of more closely. One that was never seen at work is not
 * seen to end.
 */
import type { ViewState } from '@localix-code/contracts'
import { BUSY } from '@localix-code/ui'

type Chats = Pick<ViewState, 'sessions' | 'open'>

export function turnEnds(chats: () => Chats, chat: string): () => boolean {
  const isAtWork = (): boolean | null => {
    const row = chats().sessions.find(({ id }) => id === chat)
    return row === undefined ? null : BUSY[row.turn]
  }
  /** When its turn began, where the page has it open and at work. */
  const began = (): number | null => {
    const turn = Object.values(chats().open).find(({ id }) => id === chat)?.turn
    return turn !== undefined && BUSY[turn.state] ? (turn.since ?? null) : null
  }
  const since = began()
  let wasAtWork = isAtWork() === true
  return () => {
    const is = isAtWork()
    if (wasAtWork && is === false) return true
    wasAtWork ||= is === true
    // It was stopped and the next one begun between two looks.
    const now = began()
    return since !== null && now !== null && now !== since
  }
}
