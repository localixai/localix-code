/**
 * In-flight flow control for a person's terminals (`person-terminals.ts`): over a remote relay
 * link, rapid trackpad/touch scrolling or window resizing can otherwise queue dozens of unacked
 * RPCs and megabytes of redundant full-screen frames. At most one scroll and one resize per
 * terminal stay on the wire at a time; anything arriving meanwhile coalesces (scroll deltas add
 * up, resize keeps the latest cell size) and flushes in a single RPC as soon as the in-flight
 * call settles. Local links settle in ~1 ms, so latency stays zero locally while remote scrolling
 * and resizing become smooth and stop the instant the gesture ends.
 */
import type { CellSize } from '@localix-code/contracts'

import type { TermFlow } from './state.ts'
import { without } from './state.ts'
import { ask, showing, shownOf } from './terminal-panes.ts'
import type { Tx } from './tx.ts'

/** Bounds accumulated relative scroll rows to a safe wire range. */
const MAX_PENDING_SCROLL = 10_000

const IDLE: TermFlow = {
  scrollFlight: 0,
  pendingScroll: 0,
  resizing: false,
  pendingSize: null,
  sentSize: null,
}

/** A terminal by its id, and the pane it was scrolled or sized in. */
interface At {
  readonly pane: string
  readonly id: string
}

const flowOf = (tx: Tx, id: string): TermFlow => tx.state.termFlow[id] ?? IDLE

function setFlow(tx: Tx, id: string, next: TermFlow): void {
  tx.state = { ...tx.state, termFlow: { ...tx.state.termFlow, [id]: next } }
}

/** Clears all per-terminal in-flight flow state (e.g. on a fresh connection). */
export function resetTermFlow(tx: Tx): void {
  tx.state = { ...tx.state, termFlow: {} }
}

/** Drops flow state for terminal `id` once no pane shows it or it ended/closed. */
export function dropTermFlow(tx: Tx, id: string): void {
  if (tx.state.termFlow[id] === undefined) return
  tx.state = { ...tx.state, termFlow: without(tx.state.termFlow, id) }
}

/**
 * Syncs `sentSize` when an incoming frame reports a different PTY size (e.g. another device
 * resized the same terminal), so a subsequent local refit to our previous size is not skipped.
 */
export function onFrameSize(tx: Tx, id: string, size: CellSize): void {
  const flow = tx.state.termFlow[id]
  if (flow === undefined || flow.resizing || flow.sentSize === null) return
  if (flow.sentSize.cols === size.cols && flow.sentSize.rows === size.rows) return
  setFlow(tx, id, { ...flow, sentSize: null })
}

const clampScroll = (rows: number): number =>
  Math.max(-MAX_PENDING_SCROLL, Math.min(MAX_PENDING_SCROLL, rows))

/**
 * Scrolls terminal `id` by `by` rows (or jumps straight to the live screen when `by === null`).
 * Relative scrolls coalesce while a previous scroll is in flight; jumping to the bottom always
 * clears any pending relative scroll and sends at once.
 */
export function queueScroll(tx: Tx, pane: string, id: string, by: number | null): void {
  const flow = flowOf(tx, id)
  if (by === null) {
    setFlow(tx, id, { ...flow, scrollFlight: flow.scrollFlight + 1, pendingScroll: 0 })
    ask(tx, '_ai.localix/terminals/scrollTo', { terminalId: id }, { action: 'scroll', pane, id })
    return
  }
  const delta = Math.trunc(by)
  if (delta === 0) return
  if (flow.scrollFlight > 0) {
    setFlow(tx, id, { ...flow, pendingScroll: clampScroll(flow.pendingScroll + delta) })
    return
  }
  sendScroll(tx, { pane, id }, delta)
}

/** The one scroll on the wire, with none waiting after it. */
function sendScroll(tx: Tx, { pane, id }: At, by: number): void {
  setFlow(tx, id, { ...flowOf(tx, id), scrollFlight: 1, pendingScroll: 0 })
  ask(tx, '_ai.localix/terminals/scroll', { terminalId: id, by }, { action: 'scroll', pane, id })
}

/**
 * Resizes terminal `id` to `cols` x `rows`. Duplicate requests matching the active target size are
 * skipped; requests arriving while a resize is in flight keep only the latest target size.
 */
export function queueResize(
  tx: Tx,
  at: At,
  size: CellSize,
  opts: { readonly fallback: CellSize; readonly force?: boolean },
): void {
  const { id } = at
  const flow = flowOf(tx, id)
  const effective = flow.pendingSize ?? flow.sentSize ?? opts.fallback
  if (opts.force !== true && effective.cols === size.cols && effective.rows === size.rows) return
  if (flow.resizing) {
    setFlow(tx, id, { ...flow, pendingSize: size })
    return
  }
  sendResize(tx, at, size)
}

/** The one resize on the wire, with none waiting after it. */
function sendResize(tx: Tx, { pane, id }: At, size: CellSize): void {
  setFlow(tx, id, { ...flowOf(tx, id), resizing: true, sentSize: size, pendingSize: null })
  const { cols, rows } = size
  ask(
    tx,
    '_ai.localix/terminals/resize',
    { terminalId: id, cols, rows },
    { action: 'resize', pane, id },
  )
}

/** Flushes any accumulated scroll once the in-flight scroll for `id` settles. */
export function onScrollSettled(tx: Tx, pane: string, id: string): void {
  const flow = tx.state.termFlow[id]
  if (flow === undefined) return
  const remaining = Math.max(0, flow.scrollFlight - 1)
  if (remaining > 0) {
    setFlow(tx, id, { ...flow, scrollFlight: remaining })
    return
  }
  if (flow.pendingScroll !== 0 && showing(tx, id).length > 0) {
    return sendScroll(tx, { pane, id }, flow.pendingScroll)
  }
  setFlow(tx, id, { ...flow, scrollFlight: 0, pendingScroll: 0 })
}

/** Flushes the latest pending resize once the in-flight resize for `id` settles. */
export function onResizeSettled(tx: Tx, pane: string, id: string): void {
  const flow = tx.state.termFlow[id]
  if (flow === undefined) return
  const alive = showing(tx, id).some((each) => shownOf(tx, each)?.state.at === 'running')
  if (flow.pendingSize !== null && alive) {
    return sendResize(tx, { pane, id }, flow.pendingSize)
  }
  setFlow(tx, id, { ...flow, resizing: false, pendingSize: null })
}
