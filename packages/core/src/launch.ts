/**
 * A chat started by its first prompt (`session.new` with a prompt): the page that asked hears
 * `launch` once, with the session when it was made and the prompt sent, or with a short reason
 * when it was not (and whether the agent only wanted a sign-in first, news of its state rather
 * than a failure: `sign-in.ts`), so it keeps the person's draft. A launch still waiting when the
 * daemon ends is answered as failed too.
 */
import type { SessionId, ViewId } from '@localix-code/contracts'

import { wantsSignIn } from './sign-in.ts'
import type { Launch } from './state.ts'
import type { Tx } from './tx.ts'
import { log, post } from './tx.ts'

export function launched(
  tx: Tx,
  view: ViewId | null,
  launch: Launch | null,
  session: SessionId,
): void {
  if (view && launch)
    post(tx, view, { type: 'launch', key: launch.key, session, error: null, signIn: false })
}

/** The page that asked for a launch, and the launch. */
export interface LaunchAt {
  readonly view: ViewId | null
  readonly launch: Launch | null
}

export function launchFailed(
  tx: Tx,
  { view, launch }: LaunchAt,
  reason: string,
  code: number | null = null,
): void {
  if (!launch) return
  log(tx, 'warn', `a new chat was not started: ${reason}`)
  const signIn = wantsSignIn(tx, tx.state.view.draft.harness, code)
  if (view)
    post(tx, view, { type: 'launch', key: launch.key, session: null, error: reason, signIn })
}

/** Every launch whose `session/new` waits, failed: the daemon ended before it answered. */
export function dropLaunches(tx: Tx, reason: string): void {
  for (const tag of Object.values(tx.state.calls.pending)) {
    if ('launch' in tag) launchFailed(tx, tag, reason)
  }
}
