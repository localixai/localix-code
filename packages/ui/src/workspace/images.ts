/**
 * Images opened from chat chips (unsent drafts or sent messages) in this visit, each kept under an
 * id its tab names (`docs.ts`, kind `image`): they come from the chat rather than from disk, so
 * they are bounded in memory and not kept across a reload.
 */

export interface KeptImage {
  readonly mime: string
  readonly data: string
  readonly name: string | null
}

interface KeptEntry {
  readonly image: KeptImage
  readonly fingerprint: string
}

const MAX_IMAGES = 12
const kept = new Map<string, KeptEntry>()
const byFingerprint = new Map<string, string>()
let made = 0

const fingerprintOf = (image: KeptImage): string =>
  `${image.name ?? ''}:${image.mime}:${image.data.length}:${image.data.slice(0, 64)}:${image.data.slice(-64)}`

/** `image` kept under the id a tab names it by (deduplicated by content, bounded LRU). */
export function keepImage(image: KeptImage): string {
  const fingerprint = fingerprintOf(image)
  const existing = byFingerprint.get(fingerprint)
  if (existing !== undefined) {
    const entry = kept.get(existing)
    if (entry !== undefined) {
      kept.delete(existing)
      kept.set(existing, entry)
      return existing
    }
    byFingerprint.delete(fingerprint)
  }
  made += 1
  const id = `${Date.now().toString(36)}-${made}`
  kept.set(id, { image, fingerprint })
  byFingerprint.set(fingerprint, id)
  while (kept.size > MAX_IMAGES) {
    const oldest = kept.keys().next().value
    if (oldest === undefined) break
    const dropped = kept.get(oldest)
    kept.delete(oldest)
    if (dropped !== undefined && byFingerprint.get(dropped.fingerprint) === oldest) {
      byFingerprint.delete(dropped.fingerprint)
    }
  }
  return id
}

/** The image kept under `id`; null when this visit no longer holds it. */
export function imageOf(id: string): KeptImage | null {
  const entry = kept.get(id)
  if (!entry) return null
  kept.delete(id)
  kept.set(id, entry)
  return entry.image
}
