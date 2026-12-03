/**
 * The conversation of one session: its rows in a scroller that follows the end while the agent
 * writes (`use-follow.ts`), "Load earlier messages" at the top while older history can be read
 * (and by itself when the top scrolls into view), "Jump to latest" when the person reads above,
 * and the turn's line at the foot. Rows that arrive after the screen opened rise in; rows that
 * were there, or came with the history's replay, do not. A finished turn that changed files ends
 * with its summary (`turn-summary.tsx`), and the last one with its footer (`turn-footer.tsx`:
 * the harness, when it ended, its tokens). Each row skips layout and paint while
 * off screen (`content-visibility`), so a long session stays fast. A chain's line opens the
 * Activity panel over it (`activity/`). Only the session's own items are here; an opened
 * subagent's take the chat's place (`subagents/`).
 */
import type { HistoryState, ItemId, OpenState, SessionView } from '@localix-code/contracts'
import { AnimatePresence, motion } from 'motion/react'
import { Fragment, useEffect, useMemo, useRef } from 'react'

import { Icon } from '../icons/icon.tsx'
import { lastAnswer, toRows } from '../lib/rows.ts'
import { RUNNING } from '../lib/session-facts.ts'
import { mainItems, ownItems } from '../lib/subagents.ts'
import type { TurnChanges } from '../lib/turn-changes.ts'
import { turnChanges } from '../lib/turn-changes.ts'
import { ShimmerText } from '../motion/shimmer-text.tsx'
import { MOTION } from '../motion/transitions.ts'
import { ActivityProvider, useActivityHost } from './activity/activity-context.tsx'
import { ActivityPanel } from './activity/activity-panel.tsx'
import { RetryFailed } from './retry-failed.tsx'
import { RowView } from './row-view.tsx'
import { SubagentLayer } from './subagents/subagent-layer.tsx'
import { useSubagents } from './subagents/subagents-context.tsx'
import { useSessionScope } from './session-context.tsx'
import { TurnFooter } from './turn-footer.tsx'
import { TurnLine } from './turn-line.tsx'
import { TurnSummary } from './turn-summary.tsx'
import { useFollow } from './use-follow.ts'

/** Ids present when the screen opened or while history replayed: they do not rise in. */
function useSettledIds(session: SessionView): ReadonlySet<ItemId> {
  const settled = useRef<{ id: string; ids: Set<ItemId> } | null>(null)
  if (settled.current?.id !== session.id) {
    settled.current = { id: session.id, ids: new Set(session.items.map((item) => item.id)) }
  }
  const replaying = session.open !== 'live'
  if (replaying) for (const item of session.items) settled.current.ids.add(item.id)
  return settled.current.ids
}

/** Where the last turn's summary goes: after every row. */
const END = 'end'

/** Each finished turn's changes by the row they are drawn before (the next message, or the end). */
function summariesByPlace(items: SessionView['items'], running: boolean) {
  const byPlace = new Map<string, TurnChanges>()
  for (const turn of turnChanges(items, running)) byPlace.set(turn.before ?? END, turn)
  return byPlace
}

function placed(changes: TurnChanges | undefined) {
  return changes ? (
    <div className="lx-row">
      <TurnSummary changes={changes} />
    </div>
  ) : null
}

/**
 * What a chat with `rows` shown says around them: the earlier messages alone in the middle while
 * nothing else is there to read (`alone`), and the invitation to ask in a chat with all its
 * history, nothing said and no turn under way (`ask`).
 */
export function emptyFace(
  rows: number,
  history: HistoryState,
  open: OpenState,
  running: boolean,
): { readonly alone: boolean; readonly ask: boolean } {
  const none = rows === 0
  return {
    alone: none && history !== 'complete',
    ask: none && history === 'complete' && open === 'live' && !running,
  }
}

function Older(props: { readonly session: SessionView; readonly alone: boolean }) {
  const { session, alone } = props
  const scope = useSessionScope()
  const sentinel = useRef<HTMLDivElement>(null)
  const more = session.history === 'more'
  useEffect(() => {
    const node = sentinel.current
    if (!node || !more) return undefined
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        scope.post({ type: 'history.older', session: scope.id })
      }
    })
    observer.observe(node)
    return () => observer.disconnect()
  }, [more, scope])
  if (session.history === 'complete') return null
  return (
    <div ref={sentinel} className="lx-older" data-alone={alone ? '' : undefined}>
      {more ? (
        <button
          type="button"
          className="lx-link-button"
          onClick={() => scope.post({ type: 'history.older', session: scope.id })}
        >
          Load earlier messages
        </button>
      ) : (
        <ShimmerText>Loading earlier messages</ShimmerText>
      )}
    </div>
  )
}

function Jump({ away, jump }: { readonly away: boolean; readonly jump: () => void }) {
  return (
    <AnimatePresence>
      {away ? (
        <motion.button
          type="button"
          className="lx-jump"
          onClick={jump}
          initial={{ opacity: 0, y: 6, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 4, scale: 0.98 }}
          transition={MOTION.item}
        >
          <Icon name="arrow-up" size={12} className="lx-jump-icon" />
          Jump to latest
        </motion.button>
      ) : null}
    </AnimatePresence>
  )
}

export function Transcript(props: { readonly session: SessionView; readonly icon: string | null }) {
  const { session, icon } = props
  const scroller = useRef<HTMLDivElement>(null)
  const content = useRef<HTMLDivElement>(null)
  const items = useMemo(() => mainItems(session.items), [session.items])
  const subagents = useSubagents()
  const own = useMemo(
    () => ownItems(session.items, subagents.all, null),
    [session.items, subagents.all],
  )
  const launches = useMemo(() => new Set(subagents.byId.keys()), [subagents.byId])
  const rows = useMemo(() => toRows(own.items, launches, own.anchors), [own, launches])
  const answer = useMemo(() => lastAnswer(rows), [rows])
  const opened = subagents.shown ? subagents.byId.get(subagents.shown) : undefined
  const settled = useSettledIds(session)
  const follow = useFollow(scroller, content, session.id, session.items[0]?.id)
  const running = RUNNING[session.turn.state]
  const changes = useMemo(() => summariesByPlace(items, running), [items, running])
  const face = emptyFace(rows.length, session.history, session.open, running)
  const activity = useActivityHost()
  const shown = activity.shown ? rows.find((row) => row.id === activity.shown) : undefined
  return (
    <ActivityProvider value={activity.control}>
      <div className="lx-transcript">
        <div ref={scroller} className="lx-scroller" onScroll={follow.onScroll}>
          <div ref={content} className="lx-log" aria-busy={running}>
            <Older session={session} alone={face.alone} />
            {face.ask ? <p className="lx-empty-chat">Ask anything to start.</p> : null}
            {rows.map((row) => (
              <Fragment key={row.id}>
                {placed(changes.get(row.id))}
                <RowView row={row} fresh={!settled.has(row.id)} last={row.id === answer} />
              </Fragment>
            ))}
            {placed(changes.get(END))}
            <RetryFailed
              session={session.id}
              items={items}
              idle={!running && session.asks.length === 0}
            />
            <TurnLine turn={session.turn} asking={session.asks.length > 0} />
            <TurnFooter
              state={session.turn.state}
              since={session.turn.since}
              icon={icon}
              name={session.harness?.name ?? ''}
              tokens={session.usage?.lastTurn ?? null}
              said={rows.length > 0}
            />
          </div>
        </div>
        <Jump away={follow.away} jump={follow.jump} />
        {opened ? (
          <SubagentLayer key={opened.id} subagent={opened} turn={session.turn.state} />
        ) : null}
        {shown && 'steps' in shown ? (
          <ActivityPanel steps={shown.steps} close={activity.close} />
        ) : null}
      </div>
    </ActivityProvider>
  )
}
