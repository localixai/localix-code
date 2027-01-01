/**
 * Where the chat stands in this window, for the small window to come out of it and go back into it: at its
 * field, about as wide as the small window, since that is the part both have.
 */
import type { SmallWindowPlace } from './port.ts'

/** The small window is not wider than this (`--lx-dialog-width`). */
const WIDTH_MOST = 480

/** The part of a field that becomes the small window: its middle. */
export function placeIn({ x, y, width, height }: SmallWindowPlace): SmallWindowPlace {
  const takes = Math.min(width, WIDTH_MOST)
  return { x: x + (width - takes) / 2, y, width: takes, height }
}

/** The field of the chat in sight; null, no chat is. */
export function chatPlace(
  page: Pick<Document, 'querySelectorAll'> = document,
): SmallWindowPlace | null {
  for (const field of page.querySelectorAll('.lx-session .lx-composer')) {
    const { x, y, width, height } = field.getBoundingClientRect()
    if (width > 0 && height > 0) return placeIn({ x, y, width, height })
  }
  return null
}
