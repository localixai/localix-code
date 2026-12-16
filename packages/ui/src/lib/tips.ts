/**
 * The tips said over the composer when nothing else is said there: what the chat can do that a
 * person may not know yet (not `@` and `/`, which the field's placeholder says already), and the
 * commands the chat's own agent offers. Pure: the pool from what
 * the chat knows, and the pick, which takes the tip seen least (the pool's order breaks a tie)
 * and never the one on screen. The line picks again on an event, a chat opened or a message sent,
 * never on a clock.
 */
import type { CommandView } from '@localix-code/contracts'

export interface Tip {
  /** Stable across the pool's rebuilds, so how often each was seen is kept by it. */
  readonly id: string
  readonly text: string
  /** Typed into the composer for the person to finish and send; never sent for them. */
  readonly insert: string | null
}

/** What the pool is made from. */
export interface TipFacts {
  readonly commands: readonly CommandView[]
  /** Enter sends (Shift+Enter breaks a line), by the person's setting. */
  readonly enterSends: boolean
  /** An agent is there to work: only then is a message said to wait its turn behind it. */
  readonly agent: boolean
  /** Under a finger: no file is dropped and no Shift key is held, so neither is told. */
  readonly touch?: boolean
}

/** How many of the agent's commands may be tips: a long list would crowd the rest out. */
const MOST_COMMANDS = 8

const CHAT: readonly Tip[] = [
  { id: 'queue', text: 'Send while the agent works: your message waits its turn.', insert: null },
  { id: 'drop', text: 'Drop a file on the chat, or paste an image, to attach it.', insert: null },
  {
    id: 'implicit',
    text: 'What you have open goes with your message: press its chip to leave it out.',
    insert: null,
  },
]

const NEW_LINE: Tip = { id: 'line', text: 'Shift+Enter starts a new line.', insert: null }

function commandTip(command: CommandView): Tip {
  const what = command.description.trim().replace(/\.$/, '')
  return {
    id: `command:${command.name}`,
    text: `/${command.name}: ${what}.`,
    insert: `/${command.name} `,
  }
}

/** Every tip the chat may say now. */
export function tipPool(facts: TipFacts): readonly Tip[] {
  const commands = facts.commands
    .filter((command) => command.description.trim().length > 0)
    .slice(0, MOST_COMMANDS)
    .map(commandTip)
  const own = CHAT.filter(
    (tip) => (facts.agent || tip.id !== 'queue') && !(facts.touch === true && tip.id === 'drop'),
  )
  const chat = [...own, ...(facts.enterSends && facts.touch !== true ? [NEW_LINE] : [])]
  // One of the chat's own, then one of the agent's, so neither waits behind the whole other.
  const longest = Math.max(chat.length, commands.length)
  return Array.from({ length: longest }, (_, at) => [chat[at], commands[at]]).flatMap((pair) =>
    pair.filter((tip): tip is Tip => tip !== undefined),
  )
}

/** The tip to say next: the least seen that is not `shown`; null when there is none. */
export function pickTip(
  pool: readonly Tip[],
  seen: ReadonlyMap<string, number>,
  shown: string | null,
): Tip | null {
  let best: Tip | null = null
  let fewest = Number.POSITIVE_INFINITY
  for (const tip of pool) {
    const times = seen.get(tip.id) ?? 0
    if (tip.id !== shown && times < fewest) {
      best = tip
      fewest = times
    }
  }
  return best
}
