/**
 * The window's chat as the person reads it: their question without the app it is of, the answer
 * without the line an idea for the project came in (`idea.ts`) and the numbers of the lines put
 * right (`mend.ts`). An item that is as it came stays the same one, so it is not drawn again. Pure.
 */
import type { Item, SessionView } from '@localix-code/contracts'

import { DEEDS } from './deeds.ts'
import { ideaIn } from './idea.ts'
import { unnumbered } from './mend.ts'
import { PUT_FENCE } from './result.ts'
import { askedIn } from './spot-face.ts'

const known = new WeakMap<Item, Item>()

/** What they asked, without the app it was asked of: the window stands over it. */
function shownAsk(item: Extract<Item, { readonly echo: unknown }>): Item {
  const words = item.parts.filter((part) => !('source' in part && part.source === 'view'))
  const parts = words.map((part) => ('text' in part ? { ...part, text: part.text.trim() } : part))
  return { ...item, parts }
}

/** The buttons whose answer comes by the text's lines, as the chat names them. */
const BY_LINES: ReadonlySet<string> = new Set(
  Object.values(DEEDS).flatMap(({ label, gives }) => (gives === 'mends' ? [label] : [])),
)

/** Whether a message is a press of such a button. */
const asksByLines = ({ parts }: Extract<Item, { readonly echo: unknown }>): boolean =>
  parts.some((part) => 'text' in part && BY_LINES.has(part.text.trim()))

/** `byLines`: it answers such a button. */
function shownItem(item: Item, byLines: boolean): Item {
  if ('echo' in item) {
    const now = known.get(item) ?? shownAsk(item)
    known.set(item, now)
    return now
  }
  if (!('markdown' in item) || 'startedAt' in item) return item
  const was = known.get(item)
  if (was !== undefined) return was
  const { text } = ideaIn(item.markdown, !item.streaming)
  // A text for the app is a block with its own Insert: how it was marked is no language of it.
  const markdown = (byLines ? unnumbered(text) : text).replaceAll(`\`\`\`${PUT_FENCE}\n`, '```\n')
  const now = markdown === item.markdown ? item : { ...item, markdown }
  known.set(item, now)
  return now
}

/** Several parts of the window read it at each word of an answer: it is made once for all of them. */
const shown = new WeakMap<SessionView, SessionView>()

export function shownSession(session: SessionView): SessionView {
  const was = shown.get(session)
  if (was !== undefined) return was
  let byLines = false
  const items = session.items.map((item) => {
    if ('echo' in item) byLines = asksByLines(item)
    return shownItem(item, byLines)
  })
  const now = { ...session, items }
  shown.set(session, now)
  return now
}

/** What a session is called: the last question in it. Empty, nothing was asked. */
export const titleOf = (session: SessionView | undefined): string =>
  session === undefined ? '' : askedIn(shownSession(session).items)
