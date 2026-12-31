/**
 * Whether the focus has left a thing: to a part of it is not, and neither is a window that is left, which keeps the focus where it
 * was and has it there again as the person comes back.
 */
import type { FocusEvent } from 'react'

/** For `onBlur` of what holds the thing: calls `left` once the focus is nowhere in it. */
export const focusLeft =
  (left: () => void) =>
  ({ currentTarget, relatedTarget }: FocusEvent<HTMLElement>): void => {
    if (currentTarget.contains(relatedTarget)) return
    queueMicrotask(() => {
      if (!currentTarget.contains(document.activeElement)) left()
    })
  }
