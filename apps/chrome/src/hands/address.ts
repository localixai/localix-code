/**
 * Where an agent's `url` opens, as the desktop's pages decide it: web addresses only (http or
 * https), https when no scheme is given but http for this machine, where a dev server serves
 * plain http. Anything else is refused with why, and nothing opens.
 */

const LOCAL = ['localhost', '0.0.0.0']

/** Whether `host` (with its port) is this machine. */
function local(host: string): boolean {
  const colon = host.lastIndexOf(':')
  const name = colon < 0 ? host : host.slice(0, colon)
  return LOCAL.includes(name) || name.startsWith('127.') || host.startsWith('[::1]')
}

/** `url` as a tab loads it, or an `Error` that says why it does not. */
export function webAddress(url: string): string {
  const split = url.indexOf('://')
  if (split < 0) {
    const host = url.split(/[/?#]/)[0] ?? ''
    return webAddress(`${local(host) ? 'http' : 'https'}://${url}`)
  }
  const scheme = url.slice(0, split)
  if (!/^https?$/i.test(scheme)) {
    throw new Error(`only http and https addresses open in the browser, not ${scheme}:`)
  }
  if (!/^[\x21-\x7e]+$/.test(url) || !URL.canParse(url) || new URL(url).hostname === '') {
    throw new Error(`\`${url}\` is not an address: give it whole, with no spaces`)
  }
  return url
}
