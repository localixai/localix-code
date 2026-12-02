/**
 * Reading fields of what the daemon sent, as the view model needs them: the SDK has decoded each
 * message against the daemon's schemas at the edge (LS-TS-3), and these readers turn the open
 * shapes into the view's closed ones, a missing field reading as null. Our own `_meta` keys,
 * which the SDK leaves inside ACP's open `_meta`, are read only through its `readMeta` (`metaOf`).
 */
import type { ReceivedCarriers, WithMeta } from '@localix-ai/localixd-sdk'
import { readMeta } from '@localix-ai/localixd-sdk'
import type { SessionId } from '@localix-code/contracts'
import { boolean, number, sessionId, string } from '@localix-code/contracts'

export type Obj = Readonly<Record<string, unknown>>

export function obj(input: unknown): Obj | null {
  return typeof input === 'object' && input !== null && !Array.isArray(input)
    ? (input as Obj)
    : null
}

export const str = (from: Obj | null, key: string): string | null => string(from?.[key])
export const num = (from: Obj | null, key: string): number | null => number(from?.[key])
export const bool = (from: Obj | null, key: string): boolean | null => boolean(from?.[key])
export const child = (from: Obj | null, key: string): Obj | null => obj(from?.[key])

/** The field as a list of objects; anything else in it is skipped. */
export function list(from: Obj | null, key: string): readonly Obj[] {
  const value = from?.[key]
  if (!Array.isArray(value)) return []
  return value.flatMap((entry: unknown): Obj[] => {
    const read = obj(entry)
    return read ? [read] : []
  })
}

/** The field as a list of strings. */
export function strings(from: Obj | null, key: string): readonly string[] {
  const value = from?.[key]
  if (!Array.isArray(value)) return []
  return value.flatMap((entry: unknown): string[] => {
    const read = string(entry)
    return read === null ? [] : [read]
  })
}

/**
 * Our `_meta` key `key` on `from`, a `carrier` (the SDK's name of its type), decoded by the SDK's
 * `readMeta`; null when it is absent or does not fit the schema. A carrier the client does not
 * receive, or a key the schemas do not put on that carrier, does not compile.
 */
export function metaOf<
  C extends keyof ReceivedCarriers,
  K extends keyof ReceivedCarriers[C] & string,
>(carrier: C, from: Obj | null, key: K): NonNullable<ReceivedCarriers[C][K]> | null {
  // `from` is a part of a message the SDK decoded as `carrier`: its `_meta` is an object or none.
  const read = readMeta(carrier, from as WithMeta | null, key)
  return read.ok ? (read.value ?? null) : null
}

/**
 * The tag of a value of an open union (a content block, an update, an option) when the SDK knows
 * its variant, by the SDK's own `isKnown*` guard; null for a variant the daemon added later. A
 * registry over the known tags is then exhaustive: a variant a newer SDK adds fails to compile
 * until it has an entry.
 */
export function knownTag<U, K extends U, T extends string>(
  value: Obj | null,
  isKnown: (value: U) => value is K,
  tag: (value: K) => T,
): T | null {
  if (value === null) return null
  // The SDK decoded it as a `U` at the edge; the guard reads only its tag.
  const read = value as unknown as U
  return isKnown(read) ? tag(read) : null
}

/** The session a message names. */
export function sessionOf(from: Obj | null): SessionId | null {
  const raw = str(from, 'sessionId')
  return raw === null ? null : sessionId(raw)
}

/** Ms since the epoch of an ISO time, or null. */
export function time(from: Obj | null, key: string): number | null {
  const raw = str(from, key)
  if (raw === null) return null
  const parsed = Date.parse(raw)
  return Number.isNaN(parsed) ? null : parsed
}

/** A value from a closed set, else the fallback. */
export function within<const T extends string>(
  values: readonly T[],
  raw: string | null,
  fallback: T,
): T {
  return raw !== null && (values as readonly string[]).includes(raw) ? (raw as T) : fallback
}

const MAX_RAW = 8 * 1024

/** Raw input or output as pretty JSON, cut at 8 KiB; null when none came. */
export function pretty(value: unknown): string | null {
  if (value === undefined || value === null) return null
  const text = typeof value === 'string' ? value : (JSON.stringify(value, null, 2) ?? '')
  return text.length > MAX_RAW ? `${text.slice(0, MAX_RAW)}\n…` : text
}
