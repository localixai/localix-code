/**
 * The questions waiting on the person, docked over the composer: the first one, drawn by its kind
 * through a registry (LS-TYPE-3), and a note of how many more wait behind it.
 */
import type { Ask, SessionView } from '@localix-acp/contracts'
import { AnimatePresence } from 'motion/react'
import type { FC } from 'react'

import { FormAskCard } from './form-ask.tsx'
import { LinkAskCard } from './link-ask.tsx'
import { PermissionAskCard } from './permission-ask.tsx'

type AskViews = {
  readonly [K in Ask['kind']]: FC<{
    readonly ask: Extract<Ask, { kind: K }>
    readonly session: SessionView
  }>
}

const ASKS: AskViews = {
  permission: PermissionAskCard,
  form: FormAskCard,
  link: LinkAskCard,
}

export function Asks({ session }: { readonly session: SessionView }) {
  const first = session.asks[0]
  const more = session.asks.length - 1
  const View = first
    ? (ASKS[first.kind] as FC<{ readonly ask: Ask; readonly session: SessionView }>)
    : null
  return (
    <div className="lx-asks">
      <AnimatePresence mode="wait">
        {first && View ? <View key={first.id} ask={first} session={session} /> : null}
      </AnimatePresence>
      {more > 0 ? (
        <p className="lx-quiet lx-asks-more">
          {more} more {more === 1 ? 'question waits' : 'questions wait'}
        </p>
      ) : null}
    </div>
  )
}
