/**
 * The conversation of one session: its rows in a scroller that follows the end while the agent
 * writes (`use-follow.ts`), older history read in by itself with no button or words while the rows
 * do not fill the screen or the top comes near (`older-history.ts`), "Jump to latest" when the person reads above,
 * and the turn's line at the foot. Rows that arrive after the screen opened rise in; rows that
 * were there, or came with the chat's page of history, do not. A finished turn that changed
 * files ends with its summary (`turn-summary.tsx`), and the last one with its footer (`turn-footer.tsx`:
 * the harness, when it ended, its tokens). The rows stand at the foot of the screen, over the
 * composer, while they do not fill it, so older history read in above never moves the newest. Only the newest rows are in the page
 * (`row-window.ts`), more as the person reads up, and a streamed word builds again only the rows
 * from the one it falls in (`rows-memo.ts`), so a long session stays fast. A chain's line unfolds its
 * steps where it stands (`activity/`). Only the session's own items are here; an opened
 * subagent's take the chat's place (`subagents/`).
 */
import type { HistoryState, Item, ItemId, OpenState, SessionView } from '@localix-code/contracts'
import { AnimatePresence, motion } from 'motion/react'
import type { ReactNode, RefObject } from 'react'
import { Fragment, useEffect, useMemo, useRef } from 'react'

import { Icon } from '../icons/icon.tsx'
import { liveError } from '../lib/live-error.ts'
import type { Row } from '../lib/rows.ts'
import { answerStart, lastAnswer } from '../lib/rows.ts'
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
import { useSlots } from '../slots.tsx'
import { TurnFooter } from './turn-footer.tsx'
import { TurnLine } from './turn-line.tsx'
import { TurnSummary } from './turn-summary.tsx'
import { useSentHere } from './sent-here.ts'
import { useFollow } from './use-follow.ts'
import { fillsScreen, wantsOlder } from './older-history.ts'
import { useRowWindow } from './row-window.ts'
import { settleIds } from './settled-ids.ts'

/** Ids present when the screen opened, come with the chat's page or read in above: they do not
 *  rise in (`settled-ids.ts`). */
function useSettledIds(session: SessionView): ReadonlySet<ItemId> {
  const settled = useRef<{ open: OpenState; ids: Set<ItemId> } | null>(null)
  settled.current ??= {
    open: session.open,
    ids: new Set(session.items.map((item) => item.id)),
  }
  const opening = session.open !== 'live' || settled.current.open !== 'live'
  settleIds(settled.current.ids, session.items, opening)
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

/** The row of what stands for the last answer. */
const LAST = 'last'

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

/** Whether the chat holds all the history there is to have: nothing older is on its way. */
const ALL_HERE: { readonly [H in HistoryState]: boolean } = {
  complete: true,
  cut: true,
  more: false,
  loading: false,
}

/**
 * What a chat with `rows` shown says around them: the earlier messages alone in the middle while
 * nothing else is there to read (`alone`), and the invitation to ask in a chat with all its
 * history, nothing said and no turn under way (`ask`), drawn as a new chat's.
 */
export function emptyFace(
  rows: number,
  history: HistoryState,
  open: OpenState,
  running: boolean,
): { readonly alone: boolean; readonly ask: boolean } {
  const none = rows === 0
  return {
    alone: none && !ALL_HERE[history],
    ask: none && ALL_HERE[history] && open === 'live' && !running,
  }
}

function Older(props: {
  readonly session: SessionView
  readonly alone: boolean
  readonly scroller: RefObject<HTMLDivElement | null>
  /** Older rows kept out of the page: shown first, before history is asked of the daemon. */
  readonly hidden: number
  readonly grow: () => void
  /** How many rows are shown: a new count may leave the screen still not full. */
  readonly count: number
}) {
  const { session, alone, scroller, hidden, grow, count } = props
  const scope = useSessionScope()
  const sentinel = useRef<HTMLDivElement>(null)
  const local = hidden > 0
  const more = local || session.history === 'more'
  const latest = useRef(() => undefined as void)
  latest.current = local ? grow : () => scope.post({ type: 'history.older', session: scope.id })
  // Rows that do not fill the screen: ask again after each answer until they do or none are left.
  useEffect(() => {
    const root = scroller.current
    if (root && wantsOlder({ more, fills: fillsScreen(root), nearTop: false })) latest.current()
  }, [more, hidden, count, scroller])
  // A full screen: ask as the top comes within half a screen or so.
  useEffect(() => {
    const node = sentinel.current
    const root = scroller.current
    if (!node || !root || !more) return undefined
    const observer = new IntersectionObserver(
      (entries) => {
        const nearTop = entries.some((entry) => entry.isIntersecting)
        if (wantsOlder({ more, fills: fillsScreen(root), nearTop })) latest.current()
      },
      { root, rootMargin: '500px 0px 0px 0px' },
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [more, scroller, hidden])
  if (!local && session.history === 'complete') return null
  if (!local && session.history === 'cut') {
    if (count === 0) return null
    return <div className="lx-older lx-older-cut">Earlier messages are no longer kept</div>
  }
  // The older rows arrive over the mark; words show above rows only when they are long in coming.
  const waits = alone || (!local && session.history === 'loading')
  return (
    <div ref={sentinel} className="lx-older" data-alone={alone ? '' : undefined}>
      {waits ? <ShimmerText>Loading earlier messages</ShimmerText> : null}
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

/** The rows, each finished turn's changes after it. */
function Rows(props: {
  readonly rows: readonly Row[]
  readonly changes: ReadonlyMap<string, TurnChanges>
  /** The live failure, said over the composer and not here. */
  readonly failure: ItemId | undefined
  readonly settled: ReadonlySet<ItemId>
  readonly answer: ItemId | null
}) {
  const { rows, changes, failure, settled, answer } = props
  return (
    <>
      {rows.map((row) => (
        <Fragment key={row.id}>
          {placed(changes.get(row.id))}
          {row.id === failure ? null : (
            <RowView row={row} fresh={!settled.has(row.id)} last={row.id === answer} />
          )}
        </Fragment>
      ))}
      {placed(changes.get(END))}
    </>
  )
}

/** What stands under the last row: what the turn is at, and how it ended. */
function End(props: {
  readonly session: SessionView
  readonly icon: string | null
  readonly said: boolean
}) {
  const { turn, asks, harness, usage } = props.session
  return (
    <>
      <TurnLine turn={turn} asking={asks.length > 0} />
      <TurnFooter
        state={turn.state}
        since={turn.since}
        icon={props.icon}
        name={harness?.name ?? ''}
        tokens={usage?.lastTurn ?? null}
        said={props.said}
      />
    </>
  )
}

/** The row the chat rests at; undefined, its end. */
const restsAt = (isSmall: boolean, last: ReactNode, rows: readonly Row[]): string | undefined => {
  if (!isSmall) return undefined
  return last === null ? answerStart(rows) : LAST
}

export function Transcript(props: {
  readonly session: SessionView
  readonly icon: string | null
  readonly className?: string | undefined
  /** What a chat with nothing said shows in its middle (a new chat's own start). */
  readonly empty: ReactNode
  /** What stands for the last answer, after every row (a small window's text for an app). */
  readonly last?: ReactNode
}) {
  const { session, icon, className, last = null } = props
  const { small } = useSlots()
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
  const shown = useRowWindow(all)
  const rows = shown.rows
  const opened = subagents.shown ? subagents.byId.get(subagents.shown) : undefined
  const settled = useSettledIds(session)
  const follow = useFollow(scroller, content, session.id, {
    firstId: rows[0]?.id,
    start: restsAt(small !== undefined, last, all),
    sent: useSentHere(session),
  })
  const running = RUNNING[session.turn.state]
  const changes = useMemo(() => summariesByPlace(items, running), [items, running])
  // The live failure is said over the composer, with what can be done about it.
  const failure = liveError(items, !running && session.asks.length === 0)
  const face = emptyFace(
    all.length + (last === null ? 0 : 1),
    session.history,
    session.open,
    running,
  )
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
              hidden={shown.hidden}
              grow={shown.grow}
              count={rows.length}
            />
            {face.ask ? props.empty : null}
            <Rows
              rows={rows}
              changes={changes}
              failure={failure?.id}
              settled={settled}
              answer={answer}
            />
            {last === null ? null : <div data-row-id={LAST}>{last}</div>}
            {small ? null : <End session={session} icon={icon} said={all.length > 0} />}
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
