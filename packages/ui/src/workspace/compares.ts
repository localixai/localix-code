/**
 * The turns' changes the chat showed in this visit, each kept under an id its tab names
 * (`docs.ts`, kind `compare`): their texts come from the chat, not from the disk, so they are
 * not kept across a reload.
 */
import type { DiffFile } from '@localix-code/contracts'

const MAX_COMPARES = 10
const kept = new Map<string, readonly DiffFile[]>()
let made = 0

/** `files` kept, under the id a tab names them by (bounded LRU). */
export function keepCompare(files: readonly DiffFile[]): string {
  made += 1
  const id = `${Date.now().toString(36)}-${made}`
  kept.set(id, files)
  while (kept.size > MAX_COMPARES) {
    const oldest = kept.keys().next().value
    if (oldest === undefined) break
    kept.delete(oldest)
  }
  return id
}

/** The files kept under `id`; null when this visit holds none (a tab kept from an earlier one). */
export function compareOf(id: string): readonly DiffFile[] | null {
  const files = kept.get(id)
  if (!files) return null
  kept.delete(id)
  kept.set(id, files)
  return files
}
