/**
 * Whether the person is holding an edge that sizes the panes (the side's, the chat's, a split's
 * divider): while one is held the panes follow the pointer, but a terminal's program is told its
 * new size only once, as the edge is let go (docs/ui.md "What a pane holds keeps its place while
 * its edge moves"), so a shell or an agent redraws once, not at every step. The edges say when
 * they are held and let go; a terminal asks whether one is held and hears the letting go, and what
 * the workspace keeps of its layout and documents is written then (`writeOnRelease`).
 */

let held = 0
const released = new Set<() => void>()

/** An edge is taken hold of. */
export function holdResize(): void {
  held += 1
}

/** An edge is let go of: once none is held, every listener measures again. */
export function releaseResize(): void {
  held = Math.max(0, held - 1)
  if (held > 0) return
  for (const listener of released) listener()
}

/** Whether an edge is held now. */
export const resizeHeld = (): boolean => held > 0

/** Calls `listener` each time the last edge held is let go; answers the stop. */
export function onResizeReleased(listener: () => void): () => void {
  released.add(listener)
  return () => void released.delete(listener)
}

/**
 * What a store calls at each change it keeps: `write` runs at once, or while an edge is held once,
 * as the last one is let go, with all that changed meanwhile.
 */
export function writeOnRelease(write: () => void): () => void {
  let stop: (() => void) | null = null
  const flush = () => {
    stop?.()
    stop = null
    write()
  }
  return () => {
    if (!resizeHeld()) flush()
    else stop ??= onResizeReleased(flush)
  }
}
