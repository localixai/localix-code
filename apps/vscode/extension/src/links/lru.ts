/**
 * A bounded map that forgets the least recently used entry first, pure: what the link resolver
 * learned about paths on disk (a file, a folder, or nothing there), so a transcript's paths are
 * not stat'ed again on every render. Entries under a path can be dropped together when the disk
 * changes there.
 */
import { sep } from 'node:path'

export class Lru<V> {
  private readonly entries = new Map<string, V>()

  constructor(private readonly limit: number) {}

  get(key: string): V | undefined {
    const value = this.entries.get(key)
    if (value === undefined) return undefined
    this.entries.delete(key)
    this.entries.set(key, value)
    return value
  }

  set(key: string, value: V): void {
    this.entries.delete(key)
    this.entries.set(key, value)
    for (const oldest of this.entries.keys()) {
      if (this.entries.size <= this.limit) break
      this.entries.delete(oldest)
    }
  }

  /** Drops `path` and everything under it. */
  dropUnder(path: string): void {
    const prefix = path.endsWith(sep) ? path : `${path}${sep}`
    for (const key of this.entries.keys()) {
      if (key === path || key.startsWith(prefix)) this.entries.delete(key)
    }
  }

  /** Every key that starts with `prefix` forgotten. */
  dropStarting(prefix: string): void {
    for (const key of this.entries.keys()) if (key.startsWith(prefix)) this.entries.delete(key)
  }

  get size(): number {
    return this.entries.size
  }
}
