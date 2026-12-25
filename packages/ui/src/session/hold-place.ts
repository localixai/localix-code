/**
 * What a person pressed in the chat stays where they pressed it, whatever it opens or folds. A chat
 * at its end follows its end, and so a step opened there would push its own line off the top: the
 * person would see the last of what it holds and not the line under their finger. Read by the press
 * alone: a control that opens something (`aria-expanded`); the button that shows a long text whole
 * keeps the text's first line instead, since the button itself goes down with it.
 */

/** What stays, and how far from the top of the view it stood when pressed. */
export interface Held {
  readonly node: Element
  readonly offset: number
  /** The press opens; a fold is let go of once it has shut. */
  readonly opens: boolean
  /** The scroll it was last put right at: any other is the person's own. */
  scroll: number
}

/** The longest a fold takes to shut, after which nothing more moves by the press. */
const SHUT_MS = 500

const topOf = (node: Element): number => node.getBoundingClientRect().top

/** What a press on `target` holds; null where it opens nothing in the chat (a menu lies over it). */
function heldBy(view: Element, target: EventTarget | null): Held | null {
  const control = target instanceof Element ? target.closest('[aria-expanded]') : null
  if (!control || control.hasAttribute('aria-haspopup')) return null
  const opens = control.getAttribute('aria-expanded') === 'false'
  const node = opens && control.matches('.lx-more') ? (control.parentElement ?? control) : control
  return { node, offset: topOf(node) - topOf(view), opens, scroll: view.scrollTop }
}

/** Puts what is held back where it stood, as far as the chat scrolls; false once it is gone. */
export function keepPlace(view: Element, held: Held): boolean {
  if (!held.node.isConnected) return false
  view.scrollTop += topOf(held.node) - topOf(view) - held.offset
  held.scroll = view.scrollTop
  return true
}

/** Whether the person has scrolled `view` since `held` was last put right. */
export const movedFrom = (view: Element, held: Held | null): boolean =>
  held !== null && Math.abs(view.scrollTop - held.scroll) > 1

/**
 * Listens for presses in `view`: `hold` takes what one holds, before anything of it has opened, and
 * `release` is said when a fold has shut. Returns how to stop.
 */
export function followPresses(
  view: HTMLElement,
  hold: (held: Held) => void,
  release: (held: Held) => void,
): () => void {
  let frame = 0
  const press = (event: MouseEvent) => {
    const held = heldBy(view, event.target)
    if (held === null) return
    cancelAnimationFrame(frame)
    hold(held)
    if (held.opens) return
    const from = performance.now()
    const shut = (now: number) => {
      if (now - from < SHUT_MS) frame = requestAnimationFrame(shut)
      else release(held)
    }
    frame = requestAnimationFrame(shut)
  }
  // Heard on the way down: the control opens as the press comes back up.
  view.addEventListener('click', press, { capture: true })
  return () => {
    cancelAnimationFrame(frame)
    view.removeEventListener('click', press, { capture: true })
  }
}
