/**
 * What the daemon says of itself: `ai.localix/daemon` on the `initialize` answer (version,
 * protocol, harnesses with their icons, the device's grant), as the SDK's `connect` decoded it, and
 * harness lists. Harnesses are opaque data here: nothing branches on one (S21, localixd D1).
 */
import type { DaemonMeta } from '@localix-ai/localixd-sdk'
import type { HarnessView } from '@localix-code/contracts'
import { harnessId } from '@localix-code/contracts'

import type { Obj } from './wire.ts'
import { child, str } from './wire.ts'

interface DaemonInfo {
  readonly version: string
  readonly protocol: number
  readonly harnesses: readonly HarnessView[]
  readonly denied: readonly string[]
}

export function harnessViews(entries: readonly Obj[]): HarnessView[] {
  return entries.flatMap((entry) => {
    const id = harnessId(str(entry, 'id') ?? '')
    if (!id) return []
    return [
      {
        id,
        name: str(entry, 'name') ?? id,
        state: str(entry, 'state') ?? 'ready',
        icon: str(entry, 'icon'),
      },
    ]
  })
}

/** The capabilities a grant denies; the ui hides what they cover. */
export function deniedOf(access: Obj | null): string[] {
  const decisions = child(access, 'decisions')
  if (!decisions) return []
  return Object.entries(decisions)
    .filter(([, decision]) => decision === 'deny')
    .map(([capability]) => capability)
}

/** What `ai.localix/daemon` of the `initialize` answer says, as the view shows it. */
export function daemonInfo(daemon: DaemonMeta): DaemonInfo {
  return {
    version: daemon.version,
    protocol: daemon.protocol,
    harnesses: harnessViews(daemon.harnesses),
    denied: deniedOf(daemon.access ?? null),
  }
}
