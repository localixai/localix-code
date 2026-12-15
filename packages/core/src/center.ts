/**
 * The event center's shape, the same for every host: what informs the person is one `CenterEvent`
 * (a long piece of work under way, something done, something failed, an agent waiting for them),
 * and a host draws it on its own native surface (VS Code: a progress notification, a message
 * with a button, a badge on the chat view). The shapes make the illegal states impossible (a
 * share belongs to progress alone, a count to attention alone); the logic here is pure: the
 * share's arithmetic, one notification per event (`once`), and what an agent waiting for the
 * person holds while no chat is on screen (`hold`), read from the status the core already sends.
 */
import type { StatusView } from './api.ts'

interface Base {
  /** What the event is about; the same id is the same event (told once). */
  readonly id: string
  readonly title: string
  readonly detail: string | null
  /** Buttons, each answered with its `id`. */
  readonly actions: readonly { readonly id: string; readonly label: string }[]
}

/** Work under way. `share` is 0 to 100 when the work knows how far it is, else null. */
export interface ProgressEvent extends Base {
  readonly kind: 'progress'
  readonly share: number | null
  /** The person may stop it. */
  readonly cancellable: boolean
}

/** Something that ended: well, or not (a warning when the person's own request was refused). */
export type SettledEvent = Base &
  ({ readonly kind: 'done' } | { readonly kind: 'failed'; readonly level: 'warning' | 'error' })

/** `count` agents wait for the person. */
export interface AttentionEvent extends Base {
  readonly kind: 'attention'
  readonly count: number
}

export type CenterEvent = ProgressEvent | SettledEvent | AttentionEvent

/** A share kept to whole numbers 0 to 100; a value that is no number counts as 0. */
export function shareOf(value: number): number {
  return Number.isFinite(value) ? Math.min(100, Math.max(0, Math.round(value))) : 0
}

/**
 * How far to move a progress bar that is at `previous` (null: not started) to reach `share`;
 * never backwards, and none for work that does not know its share (null).
 */
export function increment(previous: number | null, share: number | null): number {
  if (share === null) return 0
  return Math.max(0, shareOf(share) - (previous ?? 0))
}

/** The ids already told. */
export type Seen = ReadonlySet<string>

/** Whether an event of the kind is work that updates (shown every time, starting its id afresh). */
const UPDATES: { readonly [K in CenterEvent['kind']]: boolean } = {
  progress: true,
  done: false,
  failed: false,
  attention: false,
}

/**
 * Whether `event` is shown now, and the ids told after it. A progress event always shows (it
 * updates) and starts its id afresh, so a failure after a retry is news again; any other event
 * shows once.
 */
export function once(
  seen: Seen,
  event: CenterEvent,
): { readonly show: boolean; readonly seen: Seen } {
  const next = new Set(seen)
  if (UPDATES[event.kind]) {
    next.delete(event.id)
    return { show: true, seen: next }
  }
  const show = !seen.has(event.id)
  next.add(event.id)
  return { show, seen: next }
}

/** What waits for the person while no chat is on screen. */
export interface Held {
  /** Sessions with a question open. */
  readonly asks: number
  /** Turns that ended since the chat was last on screen. */
  readonly finished: number
}

export const NOTHING_HELD: Held = { asks: 0, finished: 0 }

/**
 * `held` after `next` (the status just sent, `previous` the one before). A chat on screen holds
 * nothing: the person sees it. Otherwise the questions are those open now, and a turn that ended
 * (the sessions running or waiting fell) adds to the finished ones; a daemon that was not ready
 * in both statuses is no turn ending.
 */
export function hold(
  held: Held,
  previous: StatusView | null,
  next: StatusView,
  visible: boolean,
): Held {
  if (visible) return NOTHING_HELD
  const steady = previous !== null && previous.phase === 'ready' && next.phase === 'ready'
  const before = previous === null ? 0 : previous.running + previous.waiting
  const ended = steady ? Math.max(0, before - (next.running + next.waiting)) : 0
  return { asks: next.waiting, finished: held.finished + ended }
}

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`
}

/** The attention event for what is `held`, or null when nothing is. */
export function attentionOf(held: Held): AttentionEvent | null {
  const count = held.asks + held.finished
  if (count === 0) return null
  const parts = [
    ...(held.asks > 0 ? [`${plural(held.asks, 'question waits', 'questions wait')} for you`] : []),
    ...(held.finished > 0 ? [plural(held.finished, 'agent finished', 'agents finished')] : []),
  ]
  return {
    kind: 'attention',
    id: 'waiting',
    title: parts.join(' · '),
    detail: null,
    count,
    actions: [],
  }
}
