/**
 * Which taps leave an app around the page: a web or mail link is one, anything else a chat draws
 * as a link (a path, an anchor, a script) is not. A link marked `data-lx-asked` is one the person
 * already chose (an agent's Open, a labelled button): it opens without asking again.
 */

/** Schemes opened outside the app; any other link stays the chat's. */
const OUTSIDE = new Set(['http:', 'https:', 'mailto:'])

/** The address of a web or mail link, or null for anything else. */
export function outsideLink(href: string | null): string | null {
  if (href === null || href === '') return null
  try {
    return OUTSIDE.has(new URL(href).protocol) ? href : null
  } catch {
    return null
  }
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
