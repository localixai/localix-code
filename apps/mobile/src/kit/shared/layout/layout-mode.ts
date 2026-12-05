/**
 * The layout mode from the width and the input from the pointer: the one reader of `matchMedia`.
 *
 * Taken from Localix Remote's web client (`apps/web/src/shared/layout/layout-mode.ts`), so the phone has Remote's own
 * touch behaviour and look.
 */

/**
 * The one source for what the screen allows (docs/LAYOUT.md): the layout mode from the width and
 * the input capability from the pointer. Nothing else reads `matchMedia` (rule L-1); width-only
 * differences belong in CSS.
 */

/** What the primary pointer can do: `coarse` is a finger, `hover` a pointer that can rest. */
export interface InputCapability {
  readonly coarse: boolean
  readonly hover: boolean
}

interface MediaSource {
  /** Whether the query matches now (its fallback where the browser has no `matchMedia`). */
  readonly read: () => boolean
  readonly subscribe: (notify: () => void) => () => void
}

const canMatch = (): boolean =>
  typeof window !== 'undefined' && typeof window.matchMedia === 'function'

/**
 * One query, one `MediaQueryList` and one `change` listener however many components follow it.
 * The list lives while someone listens; a read without listeners asks the browser afresh.
 */
function mediaSource(query: string, fallback: boolean): MediaSource {
  const listeners = new Set<() => void>()
  let list: MediaQueryList | undefined
  const changed = (): void => {
    for (const listener of listeners) listener()
  }
  return {
    read: () => list?.matches ?? (canMatch() ? window.matchMedia(query).matches : fallback),
    subscribe: (notify) => {
      listeners.add(notify)
      if (!list && canMatch()) {
        list = window.matchMedia(query)
        list.addEventListener('change', changed)
      }
      return () => {
        listeners.delete(notify)
        if (listeners.size > 0 || !list) return
        list.removeEventListener('change', changed)
        list = undefined
      }
    },
  }
}

const COARSE = mediaSource('(pointer: coarse)', false)
const HOVER = mediaSource('(hover: hover)', true)

/** The input capability now, for code outside render (an effect deciding to move focus). */
export function readInput(): InputCapability {
  return { coarse: COARSE.read(), hover: HOVER.read() }
}
