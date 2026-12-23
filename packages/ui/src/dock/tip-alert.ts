/**
 * The tip over the composer, the quietest thing said there and only when nothing else is
 * (`alerts.ts` puts it last), and never in a phone's window. A new one is picked when a
 * chat opens and when the person sends a message, the least seen first (`lib/tips.ts`); a tip
 * with words to try types them into the composer for the person to finish, and × hides tips while
 * this chat screen is open.
 */
import type { Item, SessionView } from '@localix-code/contracts'
import { useEffect, useRef, useState } from 'react'
import { useComposerNow } from '../composer/composer-handle.tsx'
import type { Tip } from '../lib/tips.ts'
import { pickTip, tipPool } from '../lib/tips.ts'
import { COARSE_QUERY, matches, usePhoneWindow } from '../lib/screen.ts'
import type { Alert } from './alert.ts'

interface Shown {
  /** The moment it was picked for: the chat and how many messages the person had sent. */
  readonly at: string
  readonly tip: Tip | null
}

/** The items that are a message the person sent. */
const SENT: { readonly [K in Item['kind']]?: true } = { user: true }

/** The chat and how many messages the person has sent in it: a new one picks a new tip. */
function moment(session: SessionView): string {
  const sent = session.items.filter((item) => SENT[item.kind] && item.subagent === null)
  return `${session.id}:${sent.length}`
}

/** The chat's tip. A phone's composer says nothing over itself unasked: its screen is the chat's,
 *  as a phone's chat apps keep theirs. */
export function useTipAlert(session: SessionView, enterSends: boolean): Alert | null {
  const own = useOwnTip(session, enterSends)
  return usePhoneWindow() ? null : own
}

/** The chat's own tip, picked anew at each moment. */
function useOwnTip(session: SessionView, enterSends: boolean): Alert | null {
  const composer = useComposerNow()
  const seen = useRef(new Map<string, number>())
  const [hidden, setHidden] = useState(false)
  const [shown, setShown] = useState<Shown | null>(null)
  const at = moment(session)
  if (shown?.at !== at) {
    const pool = tipPool({
      commands: session.commands,
      enterSends,
      agent: session.harness !== null,
      touch: matches(COARSE_QUERY),
    })
    setShown({ at, tip: pickTip(pool, seen.current, shown?.tip?.id ?? null) })
  }
  const tip = shown?.at === at ? shown.tip : null
  useEffect(() => {
    if (tip) seen.current.set(tip.id, (seen.current.get(tip.id) ?? 0) + 1)
  }, [tip])
  if (hidden || !tip) return null
  const insert = tip.insert
  return {
    tone: 'tip',
    icon: null,
    text: tip.text,
    aside: null,
    action: insert
      ? { label: 'Try', run: () => composer()?.restore([{ kind: 'text', text: insert }]) }
      : null,
    hide: () => setHidden(true),
  }
}
