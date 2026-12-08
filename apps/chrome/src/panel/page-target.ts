/**
 * Where a click on a page chip leads. The chip keeps the tab it was taken from and the page's
 * address, also in a chat opened again later: its own tab while that tab still shows the page,
 * else a tab that shows it now, else a new tab at its address. Pages are told apart by address
 * without the `#` part, which a page changes as it scrolls. Only a web address is ever opened:
 * the address came with a prompt, and Chrome's own pages, scripts and files are not opened from
 * a chat.
 */

/** What a page chip keeps of its page. */
export interface PageAt {
  /** The tab it was taken from, when that is known. */
  readonly tab: number | null
  readonly url: string
}

/** A tab as Chrome tells it; `url` is missing for a tab the extension may not read. */
export interface TabNow {
  readonly id?: number
  readonly url?: string | undefined
}

export type PageTarget =
  | { readonly kind: 'focus'; readonly tab: number }
  | { readonly kind: 'open'; readonly url: string }

const WEB = new Set(['http:', 'https:'])

/** The address without its `#` part, or null for one that is not a web page's. */
function webPage(url: string): string | null {
  try {
    const at = new URL(url)
    if (!WEB.has(at.protocol)) return null
    at.hash = ''
    return at.href
  } catch {
    return null
  }
}

/** Whether `tab` shows the page at `url`, its `#` part aside. */
const shows = (tab: TabNow, url: string): boolean =>
  tab.url !== undefined &&
  (tab.url === url || (webPage(tab.url) ?? tab.url) === (webPage(url) ?? url))

/** Where the chip of `page` leads, given the tabs open now; null when there is nowhere to go. */
export function pageTarget(page: PageAt, tabs: readonly TabNow[]): PageTarget | null {
  const own = tabs.find((tab) => page.tab !== null && tab.id === page.tab && shows(tab, page.url))
  const other = own ?? tabs.find((tab) => tab.id !== undefined && shows(tab, page.url))
  if (other?.id !== undefined) return { kind: 'focus', tab: other.id }
  return webPage(page.url) === null ? null : { kind: 'open', url: page.url }
}
