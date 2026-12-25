/**
 * A chat's history as one page in the `session/resume` answer (`replayFrom` `_ai.localix/page`,
 * TERM-161): the newest turns, or what came after the cursor this core folded last. The page is
 * folded in a copy of the chat, through the same handler as a live update, and the chat is shown
 * from it in one `session.open`: it opens whole, at its end, and never fills in under the
 * person's eyes. Every update after the page's cursor comes after the answer as a live one, so
 * nothing falls between the two and nothing comes twice. A page that takes the place of what the
 * chat held (`newest`) starts from a blank chat that keeps only what the person did here.
 */
import type { PageMeta, ReplayFrom, UpdateSessionNotification } from '@localix-ai/localixd-sdk'
import type { SessionId, SessionView } from '@localix-code/contracts'

import { onSessionUpdate } from './fold.ts'
import { finalize, rowTurn } from './fold-turn.ts'
import type { Live } from './state.ts'
import { newLive } from './state.ts'
import { setTurn, turnOf, UNDER_WAY } from './turn.ts'
import type { Tx } from './tx.ts'
import { begin, emit, liveOf, setLive } from './tx.ts'
import { refreshWork } from './work.ts'

/** How many turns and bytes a chat opens with, so a long one opens fast. */
const PAGE_TURNS = 6
const PAGE_BYTES = 384 * 1024

/**
 * The page to ask for, light (`whole-tool.ts`): after the cursor when the chat holds rows up to it, else the
 * newest.
 */
export function pageFrom(tx: Tx, id: SessionId): ReplayFrom {
  const live = liveOf(tx, id)
  const held = (tx.state.view.open[id]?.items.length ?? 0) > 0
  const after = held && live?.cursor ? { after: live.cursor } : {}
  return { type: '_ai.localix/page', turns: PAGE_TURNS, bytes: PAGE_BYTES, light: true, ...after }
}

/** Whether a page follows what the chat holds; any other word takes its place. */
export const FOLLOWS: Readonly<Record<string, boolean>> = { after: true }

/** A turn the page has not said yet: it takes its state and its end from the page. */
const UNKNOWN_TURN: SessionView['turn'] = { state: 'idle', since: null, stopReason: null }

/** A chat with none of its history: what the person did here is kept, and the questions open on
 *  this connection, which the daemon puts to it once; the rest comes again. */
function blank(view: SessionView, live: Live): { view: SessionView; live: Live } {
  return {
    view: {
      ...view,
      turn: UNKNOWN_TURN,
      // The turns the page holds are counted from it.
      usage: view.usage && { ...view.usage, lastTurn: null, seen: null },
      items: [],
      plan: [],
      subagents: [],
      background: [],
      suggestions: [],
    },
    live: {
      ...newLive(live.cwd),
      resumed: true,
      sent: live.sent,
      light: live.light,
      outgoing: live.outgoing,
      queue: live.queue,
      refusal: live.refusal,
      asks: live.asks,
      taking: live.taking,
      merging: live.merging,
      cancelled: live.cancelled,
      chosenMode: live.chosenMode,
      reread: live.reread,
    },
  }
}

type Before = Pick<Live, 'older' | 'partial'>

/**
 * What is before the page: the mark older history is read from, and whether the rest comes later.
 * An agent is not asked for a chat's history while a turn runs (many would have to end the turn to
 * give it): the page is then what localixd saw of the chat, and the rest is read once the turn
 * ended (`open.ts`). `held`, as the chat it follows had it.
 */
function beforeOf(page: PageMeta, held: Live | null): Before {
  const older = page.older ?? held?.older ?? null
  return { older, partial: held?.partial ?? (!page.complete && older === null) }
}

/** What is left of the history before the page; `held`, as the chat it follows had it. */
function historyAfter(before: Before, held: SessionView['history'] | null): SessionView['history'] {
  if (before.older || before.partial) return 'more'
  return held === 'cut' ? held : 'complete'
}

/** Folds `page` into the chat and shows it, live, in one `session.open`. */
export function foldPage(tx: Tx, id: SessionId, page: PageMeta): void {
  const view = tx.state.view.open[id]
  const live = liveOf(tx, id)
  if (!view || !live) return
  const follows = FOLLOWS[page.from] === true
  const start = follows ? { view, live } : blank(view, live)
  const state = tx.state
  const scratch = begin(
    {
      ...state,
      view: { ...state.view, open: { ...state.view.open, [id]: { ...start.view, open: 'live' } } },
      live: { ...state.live, [id]: start.live },
    },
    tx.now,
  )
  for (const update of page.updates) onSessionUpdate(scratch, update as UpdateSessionNotification)
  const before = beforeOf(page, follows ? live : null)
  const ended = liveOf(scratch, id)
  if (ended) {
    const at = { cursor: page.cursor, turnCursor: page.cursor, ...before }
    scratch.state = { ...scratch.state, live: { ...scratch.state.live, [id]: { ...ended, ...at } } }
  }
  const turn = turnOf(scratch, id)
  if (turn && !UNDER_WAY[turn.state]) {
    finalize(scratch, id, null)
    // A page that never said its turn's state holds an ended turn whose end is unknown: an agent
    // saying it is idle after the answer is no new end (`fold-turn.ts`).
    if (turn.stopReason === null) {
      setTurn(scratch, id, { ...turn, stopReason: 'end_turn' })
      setLive(scratch, id, () => ({ turnUnsaid: true }))
      const row = scratch.state.view.sessions.find((each) => each.id === id)
      if (row) rowTurn(scratch, id, row.turn)
    }
  }
  refreshWork(scratch)
  commit(tx, scratch, id, historyAfter(before, follows ? view.history : null))
}

/** The copy's state taken over, and the chat shown from it whole. */
function commit(tx: Tx, scratch: Tx, id: SessionId, history: SessionView['history']): void {
  const done = scratch.state
  tx.state = {
    ...tx.state,
    live: done.live,
    asks: done.asks,
    calls: done.calls,
    peeks: done.peeks,
    seq: done.seq,
  }
  tx.effects.push(...scratch.effects)
  if (done.view.agents !== tx.state.view.agents)
    emit(tx, { op: 'agents', agents: done.view.agents })
  const shown = done.view.open[id]
  if (shown) emit(tx, { op: 'session.open', session: { ...shown, open: 'live', history } })
}
