/**
 * A chat started by its first prompt (`session.new` with a prompt): the page that asked hears
 * `launch` once, with null when the session was made and the prompt sent, or with a short reason
 * when it was not, so it keeps the person's draft. A launch still waiting when the daemon ends
 * is answered as failed too.
 */
import type { ViewId } from '@localix-code/contracts'

import type { Launch } from './state.ts'
import type { Tx } from './tx.ts'
import { log, post } from './tx.ts'

export function launched(tx: Tx, view: ViewId | null, launch: Launch | null): void {
  if (view && launch) post(tx, view, { type: 'launch', key: launch.key, error: null })
}

export function launchFailed(
  tx: Tx,
  view: ViewId | null,
  launch: Launch | null,
  reason: string,
): void {
  if (!launch) return
  log(tx, 'warn', `a new chat was not started: ${reason}`)
  if (view) post(tx, view, { type: 'launch', key: launch.key, error: reason })
}

/** Every launch whose `session/new` waits, failed: the daemon ended before it answered. */
export function dropLaunches(tx: Tx, reason: string): void {
  for (const tag of Object.values(tx.state.calls.pending)) {
    if ('launch' in tag) launchFailed(tx, tag.view, tag.launch, reason)
  }
}
