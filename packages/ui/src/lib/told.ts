/**
 * What the window tells the page about itself (docs/ui.md "What the pages are told"): attributes
 * its shell sets on `<html>` (`data-glass`, `data-buttons`, `data-reduced`, `data-full`,
 * `data-inactive`). A part
 * that changes with one reads it here and is drawn again whenever the shell changes it; the page
 * never infers these from its own events.
 */
import { useSyncExternalStore } from 'react'

const subscribe = (listener: () => void) => {
  const watch = new MutationObserver(listener)
  watch.observe(document.documentElement, { attributes: true })
  return () => watch.disconnect()
}

/** Whether the window says `data-<name>` now. */
export function useTold(name: string): boolean {
  return useSyncExternalStore(
    subscribe,
    () => document.documentElement.hasAttribute(`data-${name}`),
    () => false,
  )
}
