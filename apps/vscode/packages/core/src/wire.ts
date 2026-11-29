/**
 * Reading fields of the wire (LS-TS-3): every field the core relies on is taken through a
 * contracts decoder, so a missing or mistyped one reads as null and is never trusted as typed.
 * The generated ACP types say what is sent; these say what was received.
 */
import type { SessionId } from '@localix-acp/contracts'
import { boolean, number, sessionId, string } from '@localix-acp/contracts'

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

/** One `_meta` key of the object. */
export const meta = (from: Obj | null, key: string): unknown => child(from, '_meta')?.[key]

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
