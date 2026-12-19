/**
 * Work coalesced to the next frame that must not wait on one: a window hidden, or wholly behind
 * other windows, draws no frame (the system gives its page none), yet what the work carries (a
 * change the host sent, a question to the host) is still due. `nextFrame` runs `run` once, at the
 * next animation frame where one comes, else `LATE_MS` after it was asked for, whichever is
 * first; a page that draws is unchanged (a frame comes well within `LATE_MS`). One timer for one
 * piece of work, never a period (E5). AGENTS.md, "Nothing waits for a chance redraw".
 */

/** How long work waits for a frame before it runs without one: a few frames' time. */
const LATE_MS = 100

/** Runs `run` once: at the next frame, or `LATE_MS` later where no frame comes. */
export function nextFrame(run: () => void): void {
  let done = false
  let frame: number | null = null
  const late = setTimeout(() => once(), LATE_MS)
  const once = () => {
    if (done) return
    done = true
    clearTimeout(late)
    if (frame !== null && typeof globalThis.cancelAnimationFrame === 'function') {
      globalThis.cancelAnimationFrame(frame)
    }
    run()
  }
  // Cancel the pending animation frame once `once` runs so hidden windows do not pile up closures.
  frame = requestAnimationFrame(once)
}
