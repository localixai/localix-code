/**
 * The apps sessions are asked from (the small window), so that every device shows the same picture for a
 * session: this page says which app the person asks one from (`_ai.localix/session/app`), the list
 * says it of each (`ai.localix/app`), and an app's picture is asked once (`_ai.localix/apps/icon`).
 */
import type { CoreIntent, SessionRow } from '@localix-code/contracts'

import type { CallError } from './link.ts'
import type { Tx } from './tx.ts'
import { call, emit, log } from './tx.ts'
import { obj, str } from './wire.ts'

/** Asks for the pictures of the rows' apps that this page has none of; `again`: those localixd had
 *  none of before too. */
export function askPictures(tx: Tx, rows: readonly SessionRow[], again: boolean): void {
  const wanted = new Set(rows.flatMap(({ app }) => (app === undefined ? [] : [app.id])))
  for (const id of wanted) {
    const known = tx.state.view.apps[id]
    if (typeof known === 'string' || (known === null && !again)) continue
    emit(tx, { op: 'app', id, picture: null })
    call(tx, '_ai.localix/apps/icon', { id }, { kind: 'picture', app: id })
  }
}

export function onPicture(tx: Tx, id: string, result: unknown): void {
  const picture = str(obj(result), 'icon')
  if (picture !== null) emit(tx, { op: 'app', id, picture })
}

export function onAppIntent(
  tx: Tx,
  { session, app, picture }: Extract<CoreIntent, { readonly type: 'session.app' }>,
): void {
  const said = { ...app, ...(picture === null ? {} : { icon: picture }) }
  call(tx, '_ai.localix/session/app', { sessionId: session, app: said }, { kind: 'app' })
}

/** Only a picture is missing by it: said in the log alone. */
export function onAppFailed(tx: Tx, error: CallError): void {
  log(tx, 'warn', `a session's app: ${error.message}`)
}
