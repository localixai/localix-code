/**
 * The agent's hold on the browser follows the chat it works for. The person's message is their word
 * to go on, also after they ended the agent's work from Chrome's bar; Stop ends it in the browser
 * at once; a turn that ended lets go of the tab, so Chrome's bar goes with it; and so does the
 * panel as it closes.
 */
import type { Intent } from '@localix-code/contracts'

/** What of the hands the chat's turns reach (`HeldTabs`). */
export interface TurnHands {
  readonly rest: () => void
  readonly stop: () => void
  readonly resume: () => void
}

/** A chat's row, as far as its turn. */
interface Turn {
  readonly turn: string
}

/** What each intent of the person's says to the hands; any other says nothing. */
const SAYS: { readonly [K in Intent['type']]?: keyof TurnHands } = {
  prompt: 'resume',
  'prompt.retry': 'resume',
  'queue.now': 'resume',
  'queue.resume': 'resume',
  cancel: 'stop',
}

/** `act`, the hands told first of what the person asks. */
export function withTurns(hands: TurnHands, act: (intent: Intent) => void) {
  return (intent: Intent): void => {
    const says = SAYS[intent.type]
    if (says !== undefined) hands[says]()
    act(intent)
  }
}

/** Hears the chats' turns: the hands rest once the last of them ended. */
export function turnsHeard(hands: Pick<TurnHands, 'rest'>): (rows: readonly Turn[]) => void {
  let working = false
  return (rows) => {
    const now = rows.some((row) => row.turn !== 'idle')
    if (working && !now) hands.rest()
    working = now
  }
}
