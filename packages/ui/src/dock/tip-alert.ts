/**
 * The tip over the composer, the quietest thing said there and only when nothing else is
 * (`alerts.ts` puts it last), in a chat that has not begun; in a phone's window, and over a question that has the field's place
 * (the agent's own, or one of what it does in an app), only the host's. A new one is picked when a
 * chat opens and when the person sends a message, the least seen first (`lib/tips.ts`); a tip
 * with words to try types them into the composer for the person to finish, and × hides tips while
 * this chat screen is open. What the host offers (`tips` it says) comes before the chat's own,
 * while it stands: its action opens its page, and × hides that one alone.
 */
import type { HostTip, Item, SessionView } from '@localix-code/contracts'
import { useEffect, useRef, useState } from 'react'
import { useComposerNow } from '../composer/composer-handle.tsx'
import { listenTo } from '../composer/signals.ts'
import { useHost } from '../host.tsx'
import type { Tip } from '../lib/tips.ts'
import { pickTip, tipPool } from '../lib/tips.ts'
import { COARSE_QUERY, matches, usePhoneWindow } from '../lib/screen.ts'
import { useSlots } from '../slots.tsx'
import { useHandsAsks } from '../spot/hands-ask.ts'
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

/** The host's tips, as it says them now. */
function useHostTips(): readonly HostTip[] {
  const host = useHost()
  const [tips, setTips] = useState<readonly HostTip[]>([])
  useEffect(() => listenTo(host, { tips: (signal) => setTips(signal.tips) }), [host])
  return tips
}

export function useTipAlert(session: SessionView, enterSends: boolean): Alert | null {
  const offered = useHostAlert()
  const own = useOwnTip(session, enterSends)
  // A phone's composer says nothing over itself unasked: its screen is the chat's, as a phone's
  // chat apps keep theirs. What the host offers (an action of its own) still says itself.
  const phone = usePhoneWindow()
  // A question stands where the field does, and the chat's tips are of that field.
  const isAsked = useHandsAsks().has(session.id) || session.asks.length > 0
  // A window of the composer alone has no line over it to say one.
  const { small } = useSlots()
  // They are for who begins: under way, what stands over the field is the work.
  const isBegun = session.items.length > 0
  return small ? null : (offered ?? (phone || isAsked || isBegun ? null : own))
}

/** The first of the host's tips the person did not hide. */
function useHostAlert(): Alert | null {
  const tips = useHostTips()
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set())
  const tip = tips.find((one) => !hidden.has(one.id))
  if (!tip) return null
  return {
    tone: 'tip',
    icon: null,
    text: tip.text,
    aside: null,
    action: { label: tip.label, href: tip.url },
    hide: () => setHidden((now) => new Set([...now, tip.id])),
  }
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
