/**
 * The one listener of a page's comings and goings (TERM-160): shown and hidden, frozen and thawed,
 * brought back from the browser's cache, its window focused, its network gone, back or another.
 * Every host's page is followed by it, and what it tells is one kind of moment, which the core
 * takes as its `presence` event and a host's own lists and sessions as a return
 * (`followReturns`). A browser gives these events in no fixed order and not all of them, so each
 * moment says all that is known: whether the page is before the person, whether there is a
 * network, and for how long the page was away, by the wall clock, since a sleeping device stops
 * the other one. Events only, never a period (LS-EVT-1); a device that slept with the page in view
 * tells nothing here, and the core's own due moment, ringing late, finds it out.
 */

/** What a page or an object of it lets one listen to. */
interface Listened {
  addEventListener(type: string, heard: (event: unknown) => void): void
  removeEventListener(type: string, heard: (event: unknown) => void): void
}

/** The page as it is followed: a browser's `Window`, by the few parts used. */
export interface FollowedPage extends Listened {
  readonly document: Listened & { readonly visibilityState: string }
  readonly navigator?: { readonly onLine?: boolean }
}

/** One moment of the page. */
export interface PageMoment {
  /** The page is before the person. */
  readonly shown: boolean
  /** There is a network, as far as the browser knows. */
  readonly online: boolean
  /** How long the page was hidden or frozen until now, in ms; 0, it was not. */
  readonly away: number
  /** The network is another than before, or back. */
  readonly moved: boolean
  /** Only the window was focused: the page may have been in view all along. */
  readonly focused?: true
}

/** The kind of network a browser says it is on (`wifi`, `cellular`); null where it does not say. */
function network(page: FollowedPage): (Listened & { readonly type?: string }) | null {
  const { navigator } = page as { readonly navigator?: { readonly connection?: unknown } }
  const found = navigator?.connection
  return typeof found === 'object' && found !== null && 'addEventListener' in found
    ? (found as Listened & { readonly type?: string })
    : null
}

/** Whether the page is shown to the person now. */
export const pageShown = (page: FollowedPage): boolean =>
  page.document.visibilityState === 'visible'

/** The page as it is now, after `away` ms elsewhere: for a host whose shell tells of a return. */
export const momentNow = (page: FollowedPage, away = 0): PageMoment => ({
  shown: pageShown(page),
  online: page.navigator?.onLine !== false,
  away,
  moved: false,
})

/** The moment as the core hears it. */
export const presenceOf = ({ shown, online, away, moved }: PageMoment) =>
  ({ kind: 'presence', shown, online, away, moved }) as const

/** Tells `heard` each moment of `page`; the returned call stops it. */
export function followPresence(
  page: FollowedPage,
  heard: (moment: PageMoment) => void,
  now: () => number = Date.now,
): () => void {
  let left: number | null = pageShown(page) ? null : now()
  const link = network(page)
  let kind = link?.type
  const leave = (): void => {
    left ??= now()
  }
  const tell = (change: Partial<PageMoment> = {}): void => heard({ ...momentNow(page), ...change })
  const come = (): void => {
    if (!pageShown(page)) return
    const away = left === null ? 0 : Math.max(0, now() - left)
    left = null
    tell({ away })
  }
  const visibility = (): void => {
    if (pageShown(page)) return come()
    leave()
    tell()
  }
  const back = (event: unknown): void => {
    // A first load is shown too, and is no return.
    if ((event as { readonly persisted?: boolean }).persisted === true) come()
  }
  const focus = (): void => {
    // A focus that comes before the page is told shown is that return.
    if (left !== null) return come()
    if (pageShown(page)) tell({ focused: true })
  }
  const changed = (): void => {
    if (link?.type === kind) return
    kind = link?.type
    tell({ moved: true })
  }
  const heardOf: readonly (readonly [Listened | null, string, (event: unknown) => void])[] = [
    [page.document, 'visibilitychange', visibility],
    [page.document, 'freeze', leave],
    [page.document, 'resume', come],
    [page, 'pagehide', leave],
    [page, 'pageshow', back],
    [page, 'focus', focus],
    [page, 'online', () => tell({ online: true, moved: true })],
    [page, 'offline', () => tell({ online: false })],
    [link, 'change', changed],
  ]
  for (const [of, type, act] of heardOf) of?.addEventListener(type, act)
  return () => {
    for (const [of, type, act] of heardOf) of?.removeEventListener(type, act)
  }
}

/**
 * Calls `again` at each moment the page may reach what it could not: shown again, or its network
 * back, while it is before the person. Its window focused alone the page may never have been away,
 * so a caller may ask less then (`focused`).
 */
export function followReturns(
  page: FollowedPage,
  again: () => void,
  focused: () => void = again,
): () => void {
  return followPresence(page, (moment) => {
    if (moment.focused === true) return focused()
    if (moment.shown && moment.online) again()
  })
}

/** Calls `hidden` each time the page is hidden (another tab, the app behind the others). */
export function followHidden(page: FollowedPage, hidden: () => void): () => void {
  return followPresence(page, (moment) => {
    if (!moment.shown) hidden()
  })
}
