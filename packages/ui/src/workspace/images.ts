/**
 * Images opened from chat chips (unsent drafts or sent messages) in this visit, each kept under an
 * id its tab names (`docs.ts`, kind `image`): they come from the chat rather than from disk, so
 * they are bounded in memory and not kept across a reload.
 */
import { LruMap } from '../lib/lru.ts'

export interface KeptImage {
  readonly mime: string
  readonly data: string
  readonly name: string | null
}

interface KeptEntry {
  readonly image: KeptImage
  readonly fingerprint: string
}

/** The images by id, and their ids by what they hold: one size, and each looked up in one is
 *  looked up in the other too, so both let the same image go. */
const MAX_IMAGES = 12
const kept = new LruMap<string, KeptEntry>(MAX_IMAGES)
const byFingerprint = new LruMap<string, string>(MAX_IMAGES)
let made = 0

const fingerprintOf = (image: KeptImage): string =>
  `${image.name ?? ''}:${image.mime}:${image.data.length}:${image.data.slice(0, 64)}:${image.data.slice(-64)}`

/** `image` kept under the id a tab names it by (deduplicated by content, bounded LRU). */
export function keepImage(image: KeptImage): string {
  const fingerprint = fingerprintOf(image)
  const existing = byFingerprint.peek(fingerprint)
  if (existing !== undefined && imageOf(existing) !== null) return existing
  made += 1
  const id = `${Date.now().toString(36)}-${made}`
  kept.set(id, { image, fingerprint })
  byFingerprint.set(fingerprint, id)
  return id
}

/** The image kept under `id`; null when this visit no longer holds it. */
export function imageOf(id: string): KeptImage | null {
  const entry = kept.get(id)
  if (entry === undefined) return null
  byFingerprint.get(entry.fingerprint)
  return entry.image
}
