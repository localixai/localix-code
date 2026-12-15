/**
 * What a picked file becomes in the prompt, pure: an image the agent sees (by its extension,
 * at most 4 MiB, the most localixd reads of a file at once) or a file part the agent reads by its
 * path.
 */
import { extname } from 'node:path'

export const MAX_IMAGE_BYTES = 4 * 1024 * 1024

const IMAGE_TYPES: Readonly<Record<string, string>> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
}

/** The image type of a path by its extension, or null for any other file. */
function imageMime(path: string): string | null {
  return IMAGE_TYPES[extname(path).toLowerCase()] ?? null
}

export type AttachAs = { readonly as: 'image'; readonly mime: string } | { readonly as: 'file' }

/** An image small enough goes as an image; anything else as a file the agent can read. */
export function attachAs(path: string, size: number): AttachAs {
  const mime = imageMime(path)
  return mime !== null && size <= MAX_IMAGE_BYTES ? { as: 'image', mime } : { as: 'file' }
}
