/**
 * Whether the turn a program was begun in has ended since: the person has stopped it, or it is over, and nothing more is done for it. Every
 * chat of the machine is told of in its list, with when the person last wrote in it, and only some are open in this page, whose turns are told of more closely. One that was never seen at
 * work is not seen to end.
 */
import type { ViewState } from '@localix-code/contracts'
import { BUSY } from '@localix-code/ui'

type Chats = Pick<ViewState, 'sessions' | 'open'>

export function turnEnds(chats: () => Chats, chat: string): () => boolean {
  const row = () => chats().sessions.find(({ id }) => id === chat)
  const isAtWork = (): boolean | null => {
    const now = row()
    return now === undefined ? null : BUSY[now.turn]
  }
  /** When its turn began, where the page has it open and at work. */
  const began = (): number | null => {
    const turn = Object.values(chats().open).find(({ id }) => id === chat)?.turn
    return turn !== undefined && BUSY[turn.state] ? (turn.since ?? null) : null
  }
  const since = began()
  /** What the person wrote began it: a later word of theirs has begun another. */
  const wrote = row()?.orderAt
  let wasAtWork = isAtWork() === true
  const isEnded = (): boolean => {
    const is = isAtWork()
    if (wasAtWork && is === false) return true
    wasAtWork ||= is === true
    // It was stopped and the next one begun between two looks.
    const [now, last] = [began(), row()]
    // A chat that is not known to have been written in goes by its last message of all, which any answer moves.
    const isWritten = last !== undefined && last.orderAt !== last.updatedAt
    if (wasAtWork && wrote !== undefined && isWritten && last.orderAt > wrote) return true
    return since !== null && now !== null && now !== since
  }
  /** What was told of the chats as it was asked last, and the answer: a program asks at each of its steps, and until something else is told it is the same. */
  let seen: Chats | null = null
  let ended = false
  return () => {
    const told = chats()
    if (told !== seen) [seen, ended] = [told, ended || isEnded()]
    return ended
  }
}
