/**
 * What the phone app opens on (TERM-120). Its own machine first: a server of this phone that is in
 * place opens at once, with no choice shown (stopped, it is started as the chat reaches it); one
 * still being set up opens on its install; with none, a machine of the person's Localix Account.
 * Only with no machine at all does the first screen ask where the agents should run, once: Skip
 * there is kept, and from then on the app opens the window with no machine, whose new chat shows
 * the same ways, never the first screen again. Pure but for the page's storage it is given.
 */
const LATER = 'setup.later'

/** What the app opens on. */
export type FirstRun =
  | { readonly kind: 'machine' }
  | { readonly kind: 'install'; readonly id: string }
  | { readonly kind: 'first' }
  | { readonly kind: 'none' }

/** Keeps that Skip was chosen. */
export function keepLater(storage: Pick<Storage, 'setItem'>): void {
  storage.setItem(LATER, '1')
}

export function firstRun(sources: {
  /** This phone's servers, the first being its own machine. */
  readonly phone: readonly { readonly id: string; readonly installed: boolean }[]
  /** How many machines the account lists. */
  readonly account: number
  readonly storage: Pick<Storage, 'getItem'>
}): FirstRun {
  const own = sources.phone[0]
  if (own !== undefined)
    return own.installed ? { kind: 'machine' } : { kind: 'install', id: own.id }
  if (sources.account > 0) return { kind: 'machine' }
  return sources.storage.getItem(LATER) === '1' ? { kind: 'none' } : { kind: 'first' }
}
