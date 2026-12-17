/**
 * A small bounded LRU map for UI view caches (scroll positions, expanded tool chains, editor
 * states, diffs): keeps recently visited items warm for instant switching while bounding memory.
 */
export class LruMap<K, V> {
  private readonly items = new Map<K, V>()

  constructor(private readonly cap: number) {}

  get(key: K): V | undefined {
    if (!this.items.has(key)) return undefined
    const value = this.items.get(key) as V
    this.items.delete(key)
    this.items.set(key, value)
    return value
  }

  peek(key: K): V | undefined {
    return this.items.get(key)
  }

  set(key: K, value: V): void {
    if (this.items.has(key)) this.items.delete(key)
    this.items.set(key, value)
    while (this.items.size > this.cap) {
      const oldest = this.items.keys().next().value
      if (oldest === undefined) break
      this.items.delete(oldest)
    }
  }

  delete(key: K): void {
    this.items.delete(key)
  }

  clear(): void {
    this.items.clear()
  }
}
