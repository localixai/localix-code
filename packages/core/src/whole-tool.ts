/**
 * A call read whole (`_ai.localix/session/step`): history comes light, a call's pictures and long
 * output left with the daemon, and the ui asks for them as the person opens the call. What came is
 * folded apart, and only what the call shows is taken from it: its place and its state are the
 * chat's.
 */
import type { ItemId, SessionId, ToolItem } from '@localix-code/contracts'

import { foldApart } from './fold.ts'
import type { CallError } from './link.ts'
import { REST_LEFT } from './tools.ts'
import type { Tx } from './tx.ts'
import { call, findItem, log, put } from './tx.ts'
import { list, obj } from './wire.ts'

function toolIn(tx: Tx, session: SessionId, id: ItemId): ToolItem | null {
  const item = findItem(tx, session, id)
  return item && 'tool' in item ? item : null
}

/** Asks for the rest of a call, once at a time and only when some of it is away. */
export function requestWhole(tx: Tx, session: SessionId, id: ItemId): void {
  const tool = toolIn(tx, session, id)
  if (!tool || !REST_LEFT[tool.rest]) return
  put(tx, session, { ...tool, rest: 'loading' })
  const params = { sessionId: session, toolCallId: id }
  call(tx, '_ai.localix/session/step', params, { kind: 'step', session, tool: id })
}

export function onWhole(tx: Tx, session: SessionId, id: ItemId, result: unknown): void {
  const view = tx.state.view.open[session]
  const tool = toolIn(tx, session, id)
  if (!view || !tool) return
  const items = foldApart(tx, view, list(obj(result), 'updates'))
  const whole = items.find((item): item is ToolItem => item.id === id && 'tool' in item)
  if (!whole) return put(tx, session, { ...tool, rest: 'gone' })
  const { body, input, output, rest } = whole
  // What still says it is away the daemon gave up for good.
  put(tx, session, { ...tool, body, input, output, rest: REST_LEFT[rest] ? 'gone' : 'here' })
}

export function onWholeFailed(tx: Tx, session: SessionId, id: ItemId, error: CallError): void {
  const tool = toolIn(tx, session, id)
  if (tool) put(tx, session, { ...tool, rest: 'failed' })
  log(tx, 'warn', `call ${id} could not be read whole: ${error.message}`)
}
