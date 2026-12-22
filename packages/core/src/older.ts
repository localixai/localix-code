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
import type { CallError } from './link.ts'
import { resume } from './open.ts'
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
  // A whole message said again at its end has its beginning already.
  if (held.markdown.startsWith(older.markdown)) return held
  return { ...held, markdown: older.markdown + held.markdown }
}

export function onHistory(tx: Tx, id: SessionId, result: unknown): void {
  const answer = obj(result)
  if (answer?.['expired'] === true) return onExpired(tx, id)
  const older = str(answer, 'older')
  const items = foldInto(tx, id, list(answer, 'updates'))
  const fresh = items.filter((item) => {
    const held = findItem(tx, id, item.id)
    if (held) put(tx, id, joined(item, held))
    return !held
  })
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
