/**
 * What the daemon says of itself, read from the wire: `ai.localix/daemon` on the `initialize`
 * answer (version, protocol, harnesses with their icons, the device's grant) and harness lists. Harnesses are opaque data here: nothing branches on one (S21, localixd D1).
 */
import type { HarnessView } from '@localix-acp/contracts'
import { harnessId } from '@localix-acp/contracts'

import type { Obj } from './wire.ts'
import { child, list, num, obj, str } from './wire.ts'

/** The extension's protocol number this client was built for. */
export const PROTOCOL = 4

interface DaemonInfo {
  readonly version: string
  readonly protocol: number | null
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

/** `ai.localix/daemon` of an `initialize` answer, or null when the daemon sent none. */
export function daemonOf(result: unknown): DaemonInfo | null {
  const answer = obj(result)
  const daemon = obj(child(answer, '_meta')?.['ai.localix/daemon'])
  if (!daemon) return null
  const advertised = num(child(child(answer, 'capabilities'), '_meta'), 'ai.localix/protocol')
  return {
    version: str(daemon, 'version') ?? str(child(answer, 'info'), 'version') ?? 'unknown',
    protocol: num(daemon, 'protocol') ?? advertised,
    harnesses: harnessViews(list(daemon, 'harnesses')),
    denied: deniedOf(child(daemon, 'access')),
  }
}
