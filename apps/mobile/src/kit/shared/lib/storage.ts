/**
 * The one module that keeps values on the device, each in a versioned envelope.
 *
 * Taken from Localix Remote's web client (`apps/web/src/shared/lib/storage.ts`), so the phone has Remote's own
 * touch behaviour and look.
 */
import type { z } from 'zod'

/**
 * L5 persistence (docs/STATE.md): the only module that touches `localStorage` or
 * `sessionStorage`. Every value is an envelope `{ v, data }` under a key that names its scope,
 * its slice and its version; a read that fails to parse, carries another version or fails its
 * schema reads as nothing stored (rule S-P4: no migrations before the first real user). Storage
 * that is blocked or full fails soft: the app keeps working in memory.
 */
type StorageScope = 'app' | 'account'
type StorageArea = 'local' | 'session'

const NAME = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/
const PREFIX = 'localix'

/** Nobody signs in on the phone: what belongs to an account is not kept. */
const account: string | null = null

function accountPrefix(id: string): string {
  return `${PREFIX}:u:${encodeURIComponent(id)}:`
}

/** The key of a slice, or null for an `account` slice while nobody is signed in. */
function storageKey(scope: StorageScope, name: string, version: number): string | null {
  if (!NAME.test(name)) throw new Error(`Storage name "${name}" is not kebab-case.`)
  if (!Number.isInteger(version) || version < 1) throw new Error(`Bad version for "${name}".`)
  if (scope === 'app') return `${PREFIX}:app:${name}:v${version}`
  return account === null ? null : `${accountPrefix(account)}${name}:v${version}`
}

function area(kind: StorageArea): Storage | undefined {
  try {
    return kind === 'local' ? localStorage : sessionStorage
  } catch {
    return undefined
  }
}

function readRaw(kind: StorageArea, key: string): string | null {
  try {
    return area(kind)?.getItem(key) ?? null
  } catch {
    return null
  }
}

function writeRaw(kind: StorageArea, key: string, value: string | null): void {
  try {
    if (value === null) area(kind)?.removeItem(key)
    else area(kind)?.setItem(key, value)
  } catch {
    // Blocked (private mode) or over the quota: the value lives in memory for this tab.
  }
}

function keysWith(kind: StorageArea, prefix: string): string[] {
  const storage = area(kind)
  if (!storage) return []
  const found: string[] = []
  try {
    for (let index = 0; index < storage.length; index += 1) {
      const key = storage.key(index)
      if (key?.startsWith(prefix)) found.push(key)
    }
  } catch {
    return []
  }
  return found
}

function decode<T>(raw: string | null, version: number, schema: z.ZodType<T>): T | undefined {
  if (raw === null) return undefined
  let value: unknown
  try {
    value = JSON.parse(raw)
  } catch {
    return undefined
  }
  if (typeof value !== 'object' || value === null) return undefined
  if (Reflect.get(value, 'v') !== version) return undefined
  const parsed = schema.safeParse(Reflect.get(value, 'data'))
  return parsed.success ? parsed.data : undefined
}

/** Writes waiting for their debounce, per key; flushed on `pagehide` and when hidden. */
const pending = new Map<string, { area: StorageArea; raw: string | null }>()
let timer: ReturnType<typeof setTimeout> | undefined

/** Writes every pending value now. */
function flushStorage(): void {
  clearTimeout(timer)
  timer = undefined
  const writes = [...pending.entries()]
  pending.clear()
  for (const [key, write] of writes) writeRaw(write.area, key, write.raw)
}

function schedule(kind: StorageArea, key: string, raw: string | null, delay: number): void {
  if (delay <= 0) {
    pending.delete(key)
    writeRaw(kind, key, raw)
    return
  }
  pending.set(key, { area: kind, raw })
  clearTimeout(timer)
  timer = setTimeout(flushStorage, delay)
}

export interface PersistedOptions<T> {
  readonly scope: StorageScope
  /** Kebab-case slice name, unique across the app. */
  readonly name: string
  /** Raised on every breaking change of the stored shape; other versions read as nothing. */
  readonly version: number
  readonly schema: z.ZodType<T>
  /** `session` for per-tab values. */
  readonly area?: StorageArea
  /** Coalesces writes (a drag writes once, not per frame); 0 writes at once. */
  readonly debounceMs?: number | undefined
}

/** One persisted slice. With `entry`, one of its per-chat entries (`<key>:<entry>`). */
export interface Persisted<T> {
  key(entry?: string): string | null
  read(entry?: string): T | undefined
  write(value: T | undefined, entry?: string): void
  /** Every stored entry of a per-chat slice, by entry id. */
  entries(): Array<readonly [string, T]>
  /** Removes the value and every entry. */
  clear(): void
  /** Another tab changed this slice: the entry (or undefined for the value) and what it holds. */
  onForeignChange(listener: (entry: string | undefined, value: T | undefined) => void): () => void
}

/** Creates a persisted slice (rules S-P1..S-P3). */
export function createPersisted<T>(options: PersistedOptions<T>): Persisted<T> {
  const { scope, name, version, schema } = options
  const kind = options.area ?? 'local'
  const delay = options.debounceMs ?? 0
  storageKey(scope, name, version)
  const key = (entry?: string): string | null => {
    const base = storageKey(scope, name, version)
    if (base === null || entry === undefined) return base
    return `${base}:${encodeURIComponent(entry)}`
  }
  const current = (target: string): string | null => {
    const queued = pending.get(target)
    return queued ? queued.raw : readRaw(kind, target)
  }
  return {
    key,
    read: (entry) => {
      const target = key(entry)
      return target === null ? undefined : decode(current(target), version, schema)
    },
    write: (value, entry) => {
      const target = key(entry)
      if (target === null) return
      schedule(
        kind,
        target,
        value === undefined ? null : JSON.stringify({ v: version, data: value }),
        delay,
      )
    },
    entries: () => {
      const base = key()
      if (base === null) return []
      const found = new Set([
        ...keysWith(kind, `${base}:`),
        ...[...pending.keys()].filter((k) => k.startsWith(`${base}:`)),
      ])
      return [...found].flatMap((target) => {
        const value = decode(current(target), version, schema)
        return value === undefined
          ? []
          : [[decodeURIComponent(target.slice(base.length + 1)), value] as const]
      })
    },
    clear: () => {
      const base = key()
      if (base === null) return
      for (const target of [base, ...keysWith(kind, `${base}:`)]) {
        pending.delete(target)
        writeRaw(kind, target, null)
      }
    },
    onForeignChange: (listener) => {
      const heard = (event: StorageEvent): void => {
        const base = key()
        if (base === null || event.key === null || event.storageArea !== area(kind)) return
        if (event.key === base) listener(undefined, decode(event.newValue, version, schema))
        else if (event.key.startsWith(`${base}:`)) {
          const entry = decodeURIComponent(event.key.slice(base.length + 1))
          listener(entry, decode(event.newValue, version, schema))
        }
      }
      window.addEventListener('storage', heard)
      return () => window.removeEventListener('storage', heard)
    },
  }
}
