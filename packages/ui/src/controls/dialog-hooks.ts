/**
 * Focus management and dismissal hooks shared by modal surfaces (`Dialog`, `FlowDialog`, and
 * desktop `Drawer`): moves initial focus inside the surface, traps Tab/Shift+Tab within its
 * focusable descendants, closes on Escape before anything underneath hears it, and restores focus
 * to the previously active element when the surface unmounts.
 */
import type { RefObject } from 'react'
import { useEffect, useRef, useState } from 'react'

const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

/** A host with no layer stack: nothing to tell. */
export function noLayer(): void {}

/**
 * Whether `target` is on a surface that floats over the ones under it: a menu's panel, or another
 * modal. What opened it lets it have the focus.
 */
export const onFloating = (target: Element): boolean =>
  target.closest('.lx-popover, [aria-modal="true"]') !== null

/**
 * Focuses `input` (selecting its text) or `first` on mount, unless the content took the focus
 * itself, traps Tab/Shift+Tab and focusin inside `card`, and returns focus to the element that was
 * focused before opening.
 */
export function useFirstFocus(
  card: RefObject<HTMLElement | null>,
  first: RefObject<HTMLElement | null>,
  input?: RefObject<HTMLInputElement | null>,
): void {
  // Read as it is drawn: by its effect, what it holds may have the focus already.
  const [before] = useState(() =>
    document.activeElement instanceof HTMLElement ? document.activeElement : null,
  )
  useEffect(() => {
    const take = () =>
      (input?.current ?? first.current ?? card.current)?.focus({ preventScroll: true })
    if (!card.current?.contains(document.activeElement)) take()
    input?.current?.select()
    const keep = (event: FocusEvent) => {
      if (!(event.target instanceof Element) || card.current?.contains(event.target)) return
      if (!onFloating(event.target)) take()
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Tab' || !card.current) return
      const nodes = [...card.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
        (node) => node.offsetParent !== null || node === document.activeElement,
      )
      if (nodes.length === 0) return
      const head = nodes[0]
      const tail = nodes[nodes.length - 1]
      if (
        event.shiftKey &&
        (document.activeElement === head || document.activeElement === card.current)
      ) {
        event.preventDefault()
        tail?.focus()
      } else if (!event.shiftKey && document.activeElement === tail) {
        event.preventDefault()
        head?.focus()
      }
    }
    document.addEventListener('focusin', keep)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('focusin', keep)
      document.removeEventListener('keydown', onKey)
      before?.focus({ preventScroll: true })
    }
  }, [card, first, input, before])
}

/** LIFO stack of open modal Escape handlers so stacked surfaces close top-first and inner fields
 *  (`SearchField`) clear their query before the enclosing surface hears Escape. */
const escapeStack: { close: () => void }[] = []

/** Shuts the topmost modal surface, as Escape would: a long press's sheet giving way to a drag. */
export function shutTopSurface(): void {
  escapeStack.at(-1)?.close()
}

/**
 * A surface whose Escape is its own (a touch sheet's comes from its library) stands in the stack
 * while open, so it is the one `shutTopSurface` shuts and no surface under it takes the key.
 */
export function useOnTop(open: boolean, close: () => void): void {
  const latest = useRef(close)
  latest.current = close
  useEffect(() => {
    if (!open) return undefined
    const entry = { close: () => latest.current() }
    escapeStack.push(entry)
    return () => {
      const index = escapeStack.lastIndexOf(entry)
      if (index !== -1) escapeStack.splice(index, 1)
    }
  }, [open])
}

/**
 * Escape closes the topmost modal surface once inner controls let the key bubble up. The surface
 * keeps the place it took as it opened, whatever `close` a later drawing gives it.
 */
export function useEscape(close: () => void): void {
  const latest = useRef(close)
  latest.current = close
  useEffect(() => {
    const entry = { close: () => latest.current() }
    escapeStack.push(entry)
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      if (escapeStack.at(-1) !== entry) return
      event.preventDefault()
      event.stopPropagation()
      entry.close()
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      const index = escapeStack.lastIndexOf(entry)
      if (index !== -1) escapeStack.splice(index, 1)
    }
  }, [])
}
