/**
 * Which taps leave an app around the page: a web or mail link is one, anything else a chat draws
 * as a link (a path, an anchor, a script) is not. An address is judged as the page would follow
 * it: one with a host and no scheme (`//host/path`) leaves too, as `https:`. A link marked `data-lx-asked` is one the person
 * already chose (an agent's Open, a labelled button): it opens without asking again.
 */

/** Schemes opened outside the app; any other link stays the chat's. */
const OUTSIDE = new Set(['http:', 'https:', 'mailto:'])

/** What an address with no scheme is read against: a web page of no real host, never the page's
 *  own address, whose scheme on the Mac is the app's. */
const NOWHERE = 'https://nowhere.invalid/'

function read(href: string, base?: string): URL | null {
  try {
    return new URL(href, base)
  } catch {
    return null
  }
}

/** The address of a web or mail link, whole (its scheme said), or null for anything else. */
export function outsideLink(href: string | null): string | null {
  if (href === null || href === '') return null
  const own = read(href)
  if (own !== null) return OUTSIDE.has(own.protocol) ? href : null
  const hosted = read(href, NOWHERE)
  return hosted === null || hosted.origin === new URL(NOWHERE).origin ? null : hosted.href
}

/** The web or mail link a tap landed in, and whether the person was already asked about it. */
export function tappedLink(
  target: EventTarget | null,
): { readonly url: string; readonly asked: boolean } | null {
  const element = target instanceof Element ? target.closest('a[href]') : null
  const url = element === null ? null : outsideLink(element.getAttribute('href'))
  return url === null || element === null
    ? null
    : { url, asked: element.hasAttribute('data-lx-asked') }
}
