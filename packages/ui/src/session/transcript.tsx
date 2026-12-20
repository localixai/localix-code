/**
 * The conversation of one session: its rows in a scroller that follows the end while the agent
 * writes (`use-follow.ts`), "Load earlier messages" at the top while older history can be read
 * (and by itself when the top scrolls into view), "Jump to latest" when the person reads above,
 * and the turn's line at the foot. Rows that arrive after the screen opened rise in; rows that
 * were there, or came with the history's replay, do not. A finished turn that changed files ends
 * with its summary (`turn-summary.tsx`), and the last one with its footer (`turn-footer.tsx`:
 * the harness, when it ended, its tokens). Only the newest rows are in the page
 * (`row-window.ts`), more as the person reads up, and a streamed word builds again only the rows
 * from the one it falls in (`rows-memo.ts`), so a long session stays fast. A chain's line unfolds its
 * steps where it stands (`activity/`). Only the session's own items are here; an opened
 * subagent's take the chat's place (`subagents/`).
 */
import type { HistoryState, Item, ItemId, OpenState, SessionView } from '@localix-code/contracts'
import { AnimatePresence, motion } from 'motion/react'
import type { RefObject } from 'react'
import { Fragment, useEffect, useMemo, useRef } from 'react'

import { Icon } from '../icons/icon.tsx'
import { liveError } from '../lib/live-error.ts'
import type { Row } from '../lib/rows.ts'
import { lastAnswer } from '../lib/rows.ts'
import type { RowsMemo } from '../lib/rows-memo.ts'
import { rowsAfter } from '../lib/rows-memo.ts'
import { RUNNING } from '../lib/session-facts.ts'
import { mainItems, ownItems } from '../lib/subagents.ts'
import type { TurnChanges } from '../lib/turn-changes.ts'
import { turnChanges } from '../lib/turn-changes.ts'
import { ShimmerText } from '../motion/shimmer-text.tsx'
import { MOTION } from '../motion/transitions.ts'
import { ActivityProvider, useActivityHost } from './activity/activity-context.tsx'
import { RowView } from './row-view.tsx'
import { SubagentLayer } from './subagents/subagent-layer.tsx'
import { useSubagents } from './subagents/subagents-context.tsx'
import { useSessionScope } from './session-context.tsx'
import { TurnFooter } from './turn-footer.tsx'
import { TurnLine } from './turn-line.tsx'
import { TurnSummary } from './turn-summary.tsx'
import { useFollow } from './use-follow.ts'
import { useRowWindow } from './row-window.ts'

/** Ids present when the screen opened or committed by a replay: they do not rise in. */
function useSettledIds(session: SessionView): ReadonlySet<ItemId> {
  const settled = useRef<{ id: string; open: OpenState; ids: Set<ItemId> } | null>(null)
  if (settled.current?.id !== session.id) {
    settled.current = {
      id: session.id,
      open: session.open,
      ids: new Set(session.items.map((item) => item.id)),
    }
  }
  const replaying = session.open !== 'live' || settled.current.open !== 'live'
  if (replaying) for (const item of session.items) settled.current.ids.add(item.id)
  settled.current.open = session.open
  return settled.current.ids
}

/**
 * The chat's rows, built again on each streamed word only from the row it falls in, the rows
 * before it kept as the same objects (`rows-memo.ts`).
 */
function useRows(
  items: readonly Item[],
  launches: ReadonlySet<string>,
  anchors: ReadonlyMap<ItemId, string>,
): readonly Row[] {
  const memo = useRef<RowsMemo | null>(null)
  return useMemo(() => {
    memo.current = rowsAfter(memo.current, items, launches, anchors)
    return memo.current.rows
  }, [items, launches, anchors])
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

/** Minimum overflow (px) before scrolling up auto-prefetches older history. */
const PREFETCH_OVERFLOW = 48

function Older(props: {
  readonly session: SessionView
  readonly alone: boolean
  readonly scroller: RefObject<HTMLDivElement | null>
  readonly pinned: boolean
  /** Older rows kept out of the page: shown first, before history is asked of the daemon. */
  readonly hidden: number
  readonly grow: () => void
}) {
  const { session, alone, scroller, pinned, hidden, grow } = props
  const scope = useSessionScope()
  const sentinel = useRef<HTMLDivElement>(null)
  const local = hidden > 0
  const more = local || session.history === 'more'
  const latest = useRef(() => undefined as void)
  latest.current = local ? grow : () => scope.post({ type: 'history.older', session: scope.id })
  useEffect(() => {
    const node = sentinel.current
    const root = scroller.current
    if (!node || !root || !more || pinned) return undefined
    const observer = new IntersectionObserver(
      (entries) => {
        if (
          entries.some((entry) => entry.isIntersecting) &&
          root.scrollHeight > root.clientHeight + PREFETCH_OVERFLOW
        ) {
          latest.current()
        }
      },
      { root, rootMargin: '500px 0px 0px 0px' },
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [more, pinned, scroller, hidden])
  if (!local && session.history === 'complete') return null
  const loading = <ShimmerText>Loading earlier messages</ShimmerText>
  return (
    <div ref={sentinel} className="lx-older" data-alone={alone ? '' : undefined}>
      {more ? (
        <button type="button" className="lx-link-button" onClick={() => latest.current()}>
          Load earlier messages
        </button>
      ) : alone ? (
        loading
      ) : (
        <span className="lx-older-wait">{loading}</span>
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
          aria-label="Jump to latest"
          title="Jump to latest"
          onClick={jump}
          initial={{ opacity: 0, y: 6, scale: 0.92 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 4, scale: 0.94 }}
          transition={MOTION.item}
        >
          <Icon name="arrow-down" size={16} />
        </motion.button>
      ) : null}
    </AnimatePresence>
  )
}

export function Transcript(props: {
  readonly session: SessionView
  readonly icon: string | null
  readonly className?: string | undefined
}) {
  const { session, icon, className } = props
  const scroller = useRef<HTMLDivElement>(null)
  const content = useRef<HTMLDivElement>(null)
  const items = useMemo(() => mainItems(session.items), [session.items])
  const subagents = useSubagents()
  const own = useMemo(
    () => ownItems(session.items, subagents.all, null),
    [session.items, subagents.all],
  )
  const launches = useMemo(() => new Set(subagents.byId.keys()), [subagents.byId])
  const all = useRows(own.items, launches, own.anchors)
  const answer = useMemo(() => lastAnswer(all), [all])
  const shown = useRowWindow(all, session.id)
  const rows = shown.rows
  const opened = subagents.shown ? subagents.byId.get(subagents.shown) : undefined
  const settled = useSettledIds(session)
  const follow = useFollow(scroller, content, session.id, rows[0]?.id)
  const running = RUNNING[session.turn.state]
  const changes = useMemo(() => summariesByPlace(items, running), [items, running])
  // The live failure is said over the composer, with what can be done about it.
  const failure = liveError(items, !running && session.asks.length === 0)
  const face = emptyFace(all.length, session.history, session.open, running)
  const activity = useActivityHost(session.id)
  return (
    <ActivityProvider value={activity}>
      <div className={className ? `lx-transcript ${className}` : 'lx-transcript'}>
        <div ref={scroller} className="lx-scroller" onScroll={follow.onScroll}>
          <div ref={content} className="lx-log" aria-busy={running}>
            <Older
              session={session}
              alone={face.alone}
              scroller={scroller}
              pinned={follow.pinned}
              hidden={shown.hidden}
              grow={shown.grow}
            />
            {face.ask ? <p className="lx-empty-chat">Ask anything to start.</p> : null}
            {rows.map((row) => (
              <Fragment key={row.id}>
                {placed(changes.get(row.id))}
                {row.id === failure?.id ? null : (
                  <RowView row={row} fresh={!settled.has(row.id)} last={row.id === answer} />
                )}
              </Fragment>
            ))}
            {placed(changes.get(END))}
            <TurnLine turn={session.turn} asking={session.asks.length > 0} />
            <TurnFooter
              state={session.turn.state}
              since={session.turn.since}
              icon={icon}
              name={session.harness?.name ?? ''}
              tokens={session.usage?.lastTurn ?? null}
              said={all.length > 0}
            />
          </div>
        </div>
        <Jump away={follow.away} jump={follow.jump} />
        {opened ? (
          <SubagentLayer key={opened.id} subagent={opened} turn={session.turn.state} />
        ) : null}
      </div>
    </ActivityProvider>
  )
}
