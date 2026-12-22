/**
 * The turns' changes the chat showed in this visit, each kept under an id its tab names
 * (`docs.ts`, kind `compare`): their texts come from the chat, not from the disk, so they are
 * not kept across a reload.
 */
import type { DiffFile } from '@localix-code/contracts'

import { LruMap } from '../lib/lru.ts'

const kept = new LruMap<string, readonly DiffFile[]>(10)
let made = 0

/** `files` kept, under the id a tab names them by (the newest ones, `LruMap`). */
export function keepCompare(files: readonly DiffFile[]): string {
  made += 1
  const id = `${Date.now().toString(36)}-${made}`
  kept.set(id, files)
  return id
}

/** The files kept under `id`; null when this visit holds none (a tab kept from an earlier one). */
export const compareOf = (id: string): readonly DiffFile[] | null => kept.get(id) ?? null
