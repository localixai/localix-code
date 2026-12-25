/**
 * A chat's history older than its page, read back as the person scrolls up
 * (`_ai.localix/session/history`): a page at a time before the mark the last one gave, light, each
 * step's heavy parts left with the daemon (`whole-tool.ts`). A page may begin in the middle of an
 * answer or a call the chat already holds the rest of: the two halves are joined. A mark into a
 * history the daemon keeps no more has the chat opened anew, once.
 */
import type { Item, SessionId, ToolItem, ToolStatus } from '@localix-code/contracts'

import { refused } from './errors.ts'
import { foldInto } from './fold.ts'
import { earlierId, messageOf } from './fold-text.ts'
import type { CallError } from './link.ts'
import { resume } from './opening.ts'
import { REST_LEFT } from './tools.ts'
import type { Tx } from './tx.ts'
import { call, emit, findItem, liveOf, log, meta, put, setLive } from './tx.ts'
import { list, obj, str } from './wire.ts'

/** How many turns and bytes each page of older history reads, as the person scrolls up. */
const HISTORY_PAGE_TURNS = 12
const HISTORY_PAGE_BYTES = 512 * 1024

/** Reads the page of history older than the chat holds, once at a time. */
export function requestOlder(tx: Tx, id: SessionId): void {
  const live = liveOf(tx, id)
  const view = tx.state.view.open[id]
  if (!live?.older || !view || view.history === 'loading') return
  meta(tx, id, { history: 'loading' })
  const params = {
    sessionId: id,
    before: live.older,
    turns: HISTORY_PAGE_TURNS,
    bytes: HISTORY_PAGE_BYTES,
    light: true as const,
  }
  call(tx, '_ai.localix/session/history', params, { kind: 'history', session: id })
}

/** A state a call has before anything said one. */
const UNSAID: { readonly [S in ToolStatus]: boolean } = {
  pending: true,
  running: false,
  paused: false,
  completed: false,
  failed: false,
  cancelled: false,
}

/** A call begun in the older page and gone on with in the chat: what each half does not say. */
function joinedTool(older: ToolItem, held: ToolItem): ToolItem {
  return {
    ...held,
    title: held.title || older.title,
    tool: held.tool === 'other' ? older.tool : held.tool,
    status: UNSAID[held.status] ? older.status : held.status,
    body: held.body.length > 0 ? held.body : older.body,
    locations: held.locations.length > 0 ? held.locations : older.locations,
    input: held.input ?? older.input,
    output: held.output ?? older.output,
    parent: held.parent ?? older.parent,
    subagent: held.subagent ?? older.subagent,
    startedAt: older.startedAt ?? held.startedAt,
    endedAt: held.endedAt ?? older.endedAt,
    rest: REST_LEFT[held.rest] ? held.rest : older.rest,
  }
}

/** The two halves of one item as one; what the chat holds stands where there is no joining. */
function joined(older: Item, held: Item): Item {
  if ('tool' in older && 'tool' in held) return joinedTool(older, held)
  if (!('markdown' in older && 'markdown' in held) || older.kind !== held.kind) return held
  return { ...held, markdown: older.markdown + held.markdown }
}

/** What an item is said as, or null: a text or a thought an agent goes on with. */
const SPOKEN: ReadonlySet<Item['kind']> = new Set(['text', 'thought'])
const spoken = (item: Item): boolean => SPOKEN.has(item.kind)

/**
 * The items of an older page the chat does not hold; what it holds the rest of is joined to it.
 * An agent goes on with one message after its calls (`fold-text.ts`), so a piece of it here is not
 * the piece held under the same name: only the last one before the page's edge goes on in the
 * first one after it, and the others keep their places under names of their own.
 */
function joinedTo(tx: Tx, id: SessionId, items: readonly Item[]): Item[] {
  const held = (): readonly Item[] => tx.state.view.open[id]?.items ?? []
  const first = new Map<Item['subagent'], Item>()
  for (const item of held()) if (!first.has(item.subagent)) first.set(item.subagent, item)
  const names = new Set([...held(), ...items].map((item) => item.id))
  const wholes = liveOf(tx, id)?.wholes ?? {}
  const fresh: Item[] = []
  for (const [at, item] of items.entries()) {
    // The chat holds the message whole, as it was said again at its end.
    if ('markdown' in item && wholes[messageOf(item.id)]) continue
    const same = findItem(tx, id, item.id)
    const next = first.get(item.subagent)
    // A call the page's edge cuts stands with its other half, after it.
    const cut = (later: Item): boolean => !spoken(later) && findItem(tx, id, later.id) !== undefined
    const last = !items
      .slice(at + 1)
      .some((later) => later.subagent === item.subagent && !cut(later))
    if (next && last && spoken(item) && goesOn(item, next)) put(tx, id, joined(item, next))
    else if (!same) fresh.push(item)
    else if (!spoken(item)) put(tx, id, joined(item, same))
    else {
      const name = earlierId(item.id, (taken) => names.has(taken))
      names.add(name)
      fresh.push({ ...item, id: name })
    }
  }
  return fresh
}

/** Whether `next` is more of what `item` said: of the same message, both an answer or a thought. */
const goesOn = (item: Item, next: Item): boolean =>
  item.kind === next.kind && messageOf(item.id) === messageOf(next.id)

export function onHistory(tx: Tx, id: SessionId, result: unknown): void {
  const answer = obj(result)
  if (answer?.['expired'] === true) return onExpired(tx, id)
  const older = str(answer, 'older')
  const fresh = joinedTo(tx, id, foldInto(tx, id, list(answer, 'updates')))
  if (fresh.length > 0) emit(tx, { op: 'items.prepend', session: id, items: fresh })
  setLive(tx, id, () => ({ older, reread: false }))
  meta(tx, id, { history: older ? 'more' : answer?.['complete'] === false ? 'cut' : 'complete' })
}

/**
 * The daemon has another copy of the history than the mark was into: the chat is opened from its
 * newest page, whose mark is into that copy. When that one is gone as well, what is shown is all
 * there is to have.
 */
function onExpired(tx: Tx, id: SessionId): void {
  log(tx, 'info', `older history of ${id} is no longer kept where it was`)
  const again = liveOf(tx, id)?.reread === false && tx.state.conn.greeted
  setLive(tx, id, () => ({ older: null, reread: again }))
  if (!again) return meta(tx, id, { history: 'cut' })
  setLive(tx, id, () => ({ cursor: null }))
  resume(tx, id)
}

export function onHistoryFailed(tx: Tx, id: SessionId, error: CallError): void {
  meta(tx, id, { history: liveOf(tx, id)?.older ? 'more' : 'complete' })
  refused(tx, 'Older history could not be read', id, error)
}
