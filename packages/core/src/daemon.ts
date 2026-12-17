/**
 * What the daemon says of itself: `ai.localix/daemon` on the `initialize` answer (version,
 * protocol, harnesses with their icons, the device's grant), as the SDK's `connect` decoded it, and
 * harness lists. Harnesses are opaque data here: nothing branches on one (S21, localixd D1).
 */
import type { DaemonMeta, OutdatedMeta } from '@localix-ai/localixd-sdk'
import type {
  HarnessSource,
  HarnessView,
  OutdatedView,
  SignInKind,
  SignInMethod,
} from '@localix-code/contracts'
import { HARNESS_SOURCES, harnessId, OUTDATED_IDLES, SIGN_IN_KINDS } from '@localix-code/contracts'

import type { Obj } from './wire.ts'
import { bool, child, list, str } from './wire.ts'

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
      },
    ]
  })
}

interface DaemonInfo {
  readonly version: string
  readonly protocol: number
  readonly harnesses: readonly HarnessView[]
  readonly denied: readonly string[]
  readonly asked: readonly string[]
  readonly noRole?: true
  readonly device: string | null
}

/** A field the daemon may leave out, kept only when it says it. */
function said<K extends 'command' | 'install' | 'url'>(
  entry: Obj,
  key: K,
): Partial<Record<K, string>> {
  const value = str(entry, key)
  return value === null ? {} : ({ [key]: value } as Partial<Record<K, string>>)
}

/** The agent's own page, where the daemon names one on the web (`https:` alone: it is opened). */
const pageOf = (entry: Obj): { readonly url?: string } =>
  str(entry, 'url')?.startsWith('https://') === true ? said(entry, 'url') : {}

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
        ...said(entry, 'command'),
        ...said(entry, 'install'),
        ...pageOf(entry),
      },
    ]
  })
}

/** The capabilities a grant decides as `decision`. */
function decidedAs(access: Obj | null, decision: string): string[] {
  const decisions = child(access, 'decisions')
  if (!decisions) return []
  return Object.entries(decisions)
    .filter(([, decided]) => decided === decision)
    .map(([capability]) => capability)
}

/** The capabilities a grant denies; the ui hides what they cover. */
export const deniedOf = (access: Obj | null): string[] => decidedAs(access, 'deny')

/** The capabilities a grant leaves to the machine's owner, asked each time: the ui says the wait
 *  is theirs. */
export const askedOf = (access: Obj | null): string[] => decidedAs(access, 'ask')

/** Whether a grant is that of a device the machine gave no role (`noRole`): said only when so. */
export const roleless = (access: Obj | null): { readonly noRole?: true } =>
  bool(access, 'noRole') === true ? { noRole: true } : {}

/** What `ai.localix/daemon` of the `initialize` answer says, as the view shows it. */
export function daemonInfo(daemon: DaemonMeta): DaemonInfo {
  return {
    version: daemon.version,
    protocol: daemon.protocol,
    harnesses: harnessViews(daemon.harnesses),
    denied: deniedOf(daemon.access ?? null),
    asked: askedOf(daemon.access ?? null),
    ...roleless(daemon.access ?? null),
    device: str(daemon.access ?? null, 'device'),
  }
}

/** What `ai.localix/outdated` of the `initialize` answer says, as the view shows it; null when the
 *  `serve` is current. An idleness this client does not know reads as unknown. */
export function outdatedView(meta: OutdatedMeta | null): OutdatedView | null {
  if (meta === null) return null
  const idle = OUTDATED_IDLES.find((one) => one === meta.idle) ?? 'unknown'
  return { serve: meta.serveVersion ?? null, acp: meta.acpVersion, idle }
}
