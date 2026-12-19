/**
 * What the page hears of its surroundings (TERM-118 E5.4): the window's `online` and `offline`,
 * handed to its machines, so a machine that dropped while away waits for the network rather than
 * a timer; the moments something out of reach may be in reach again (`followWake`); and the page
 * hidden (`followHidden`), when what it holds open for a person looking is let go; and the
 * moments a stream may have gone dead with no close (`followDoubt`). Each returns how to stop
 * listening.
 */
import type { Machines } from './machines.ts'

export function followNetwork(window: Window, machines: Machines): () => void {
  const online = () => machines.network(true)
  const offline = () => machines.network(false)
  window.addEventListener('online', online)
  window.addEventListener('offline', offline)
  return () => {
    window.removeEventListener('online', online)
    window.removeEventListener('offline', offline)
  }
}

/**
 * Calls `again` at each moment the page may reach what it could not: the network back, the page
 * shown again, its window focused again (a person back at it). Events only, never a period
 * (LS-EVT-1).
 */
export function followWake(window: Window, again: () => void): () => void {
  const shown = () => {
    if (pageShown(window)) again()
  }
  const back = (event: PageTransitionEvent) => {
    if (event.persisted) again()
  }
  window.addEventListener('online', again)
  window.addEventListener('focus', again)
  window.addEventListener('pageshow', back)
  window.document.addEventListener('visibilitychange', shown)
  window.document.addEventListener('resume', again)
  return () => {
    window.removeEventListener('online', again)
    window.removeEventListener('focus', again)
    window.removeEventListener('pageshow', back)
    window.document.removeEventListener('visibilitychange', shown)
    window.document.removeEventListener('resume', again)
  }
}

/** Whether the page is shown to the person now. */
export const pageShown = (window: Window): boolean => window.document.visibilityState === 'visible'

/** Calls `hidden` each time the page is hidden (another tab, the app behind the others). */
export function followHidden(window: Window, hidden: () => void): () => void {
  const changed = () => {
    if (!pageShown(window)) hidden()
  }
  window.document.addEventListener('visibilitychange', changed)
  return () => window.document.removeEventListener('visibilitychange', changed)
}

/**
 * Tells `machines` each moment a connection may have gone dead without a close: the page shown
 * again, the network back, the page thawed or brought back from the browser's cache (a phone's
 * browser put to sleep). Each connection then proves it is alive (the core's `alive.ts`). Events
 * only, never a period (LS-EVT-1).
 */
export function followDoubt(
  window: Window,
  machines: Pick<Machines, 'wake'> & Partial<Pick<Machines, 'network'>>,
): () => void {
  const doubt = () => {
    if (machines.network && typeof window.navigator?.onLine === 'boolean') {
      machines.network(window.navigator.onLine)
    }
    machines.wake()
  }
  const shown = () => {
    if (pageShown(window)) doubt()
  }
  const back = (event: PageTransitionEvent) => {
    if (event.persisted) doubt()
  }
  window.addEventListener('online', doubt)
  window.addEventListener('focus', doubt)
  window.addEventListener('pageshow', back)
  window.document.addEventListener('visibilitychange', shown)
  window.document.addEventListener('resume', doubt)
  return () => {
    window.removeEventListener('online', doubt)
    window.removeEventListener('focus', doubt)
    window.removeEventListener('pageshow', back)
    window.document.removeEventListener('visibilitychange', shown)
    window.document.removeEventListener('resume', doubt)
  }
}
