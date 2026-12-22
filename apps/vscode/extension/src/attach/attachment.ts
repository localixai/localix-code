/**
 * What a picked file becomes in the prompt, pure: an image the agent sees (by its extension,
 * at most 4 MiB, the most localixd reads of a file at once) or a file part the agent reads by its
 * path.
 */
import { extname } from 'node:path'

import { imageMime } from '@localix-code/runtime'

export const MAX_IMAGE_BYTES = 4 * 1024 * 1024

export type AttachAs = { readonly as: 'image'; readonly mime: string } | { readonly as: 'file' }

/** An image small enough goes as an image; anything else as a file the agent can read. */
export function attachAs(path: string, size: number): AttachAs {
  // By its extension alone: a file named only `.png` has none.
  const mime = imageMime(extname(path))
  return mime !== null && size <= MAX_IMAGE_BYTES ? { as: 'image', mime } : { as: 'file' }
}
