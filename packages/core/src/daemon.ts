/**
 * What the daemon says of itself: `ai.localix/daemon` on the `initialize` answer (version,
 * protocol, harnesses with their icons, the device's grant), as the SDK's `connect` decoded it, and
 * harness lists. Harnesses are opaque data here: nothing branches on one (S21, localixd D1).
 */
import type { DaemonMeta } from '@localix-ai/localixd-sdk'
import type {
  HarnessSource,
  HarnessView,
  SignInCommand,
  SignInKind,
  SignInMethod,
} from '@localix-code/contracts'
import { HARNESS_SOURCES, harnessId, SIGN_IN_KINDS } from '@localix-code/contracts'

import type { Obj } from './wire.ts'
import { bool, child, list, str, strings } from './wire.ts'

const SOURCES: readonly string[] = HARNESS_SOURCES
const KINDS: readonly string[] = SIGN_IN_KINDS

function sourceOf(entry: Obj): HarnessSource | null {
  const source = str(entry, 'source')
  return source !== null && SOURCES.includes(source) ? (source as HarnessSource) : null
}

/**
 * Whether the daemon would take the harness away. A daemon before `removable` removed only what
 * was added from the registry, so its word is read from where the harness came from.
 */
function removableOf(entry: Obj): boolean {
  return bool(entry, 'removable') ?? sourceOf(entry) === 'installed'
}

/** A harness's ways to sign in; one without an id is left out, an unknown kind reads `other`. */
function signInOf(entry: Obj): SignInMethod[] {
  return list(entry, 'authMethods').flatMap((method) => {
    const id = str(method, 'id')
    if (!id) return []
    const kind = str(method, 'kind') ?? 'other'
    return [
      {
        id,
        name: str(method, 'name') ?? id,
        description: str(method, 'description'),
        kind: (KINDS.includes(kind) ? kind : 'other') as SignInKind,
        command: commandOf(child(method, 'terminal')),
      },
    ]
  })
}

/**
 * A terminal way's program as the daemon gives it (`terminal`, in ACP's McpServerStdio shape: the
 * command, its arguments, the variables to add); none without a program to run.
 */
function commandOf(said: Obj | null): SignInCommand | null {
  const program = str(said, 'command')
  if (!program) return null
  const env = list(said, 'env').flatMap((entry) => {
    const name = str(entry, 'name')
    const value = str(entry, 'value')
    return name === null || value === null ? [] : [{ name, value }]
  })
  return { argv: [program, ...strings(said, 'args')], env }
}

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
        source: sourceOf(entry),
        removable: removableOf(entry),
        signIn: signInOf(entry),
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
