/**
 * The window's chat as the person reads it: their question without the chips that went with it by themselves
 * (`spot-turns.ts`; until 0.24 the app it was asked of). An item that is as it came stays the same one, so it is not
 * drawn again. Pure.
 */
import type { Item, SessionView } from '@localix-code/contracts'

import { askedIn } from './spot-face.ts'

const known = new WeakMap<Item, Item>()

function shownItem(item: Item): Item {
  if (!('echo' in item)) return item
  const was = known.get(item)
  if (was !== undefined) return was
  const words = item.parts.filter((part) => !('source' in part && part.source === 'view'))
  const parts = words.map((part) => ('text' in part ? { ...part, text: part.text.trim() } : part))
  const now = { ...item, parts }
  known.set(item, now)
  return now
}

/** Several parts of the window read it at each word of an answer: it is made once for all of them. */
const shown = new WeakMap<SessionView, SessionView>()

export function shownSession(session: SessionView): SessionView {
  const was = shown.get(session)
  if (was !== undefined) return was
  const now = { ...session, items: session.items.map(shownItem) }
  shown.set(session, now)
  return now
}

/** What a session is called: the last question in it. Empty, nothing was asked. */
export const titleOf = (session: SessionView | undefined): string =>
  session === undefined ? '' : askedIn(shownSession(session).items)
