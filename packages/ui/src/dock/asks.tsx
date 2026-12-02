/**
 * The question waiting on the person, in the composer's place: the first one, drawn by its kind
 * through a registry (LS-TYPE-3), told who asks (the subagent whose step it is, else the agent)
 * and where it stands among those waiting. `asking` says whether one waits, so the composer knows
 * to step aside.
 */
import type { Ask, SessionView, SubagentView } from '@localix-code/contracts'
import { AnimatePresence } from 'motion/react'
import type { FC } from 'react'

import { subagentName } from '../lib/subagents.ts'
import { useSubagents } from '../session/subagents/subagents-context.tsx'
import type { AskPlace, AskViewProps } from './ask-frame.tsx'
import { FormAskCard } from './form-ask.tsx'
import { LinkAskCard } from './link-ask.tsx'
import { PermissionAskCard } from './permission-ask.tsx'

type AskViews = { readonly [K in Ask['kind']]: FC<AskViewProps<Extract<Ask, { kind: K }>>> }

const ASKS: AskViews = {
  permission: PermissionAskCard,
  form: FormAskCard,
  link: LinkAskCard,
}

/** Whether a question waits on the person in this session. */
export const asking = (session: SessionView): boolean => session.asks.length > 0

/** The subagent whose step the question is about; null for the session's own. */
function askedBy(
  ask: Ask,
  session: SessionView,
  byId: ReadonlyMap<string, SubagentView>,
): SubagentView | null {
  if (!('tool' in ask) || ask.tool === null) return null
  const item = session.items.find((entry) => entry.id === ask.tool)
  return item?.subagent ? (byId.get(item.subagent) ?? null) : null
}

export function Asks({ session }: { readonly session: SessionView }) {
  const subagents = useSubagents()
  const first = session.asks[0]
  if (!first) return null
  const by = askedBy(first, session, subagents.byId)
  const place: AskPlace = {
    who: by ? subagentName(by) : (session.harness?.name ?? 'The agent'),
    at: 1,
    of: session.asks.length,
  }
  const View = ASKS[first.kind] as FC<AskViewProps>
  return (
    <AnimatePresence mode="wait" initial={false}>
      <View key={first.id} ask={first} session={session} place={place} />
    </AnimatePresence>
  )
}
