/**
 * The words of a page's bar (TERM-136): what a typed address goes to, what a tab calls a page, and
 * the sizes a page can be laid out at. Pure, so the bar and its tests read the same rules.
 */
import type { PageSize } from './web-pages.ts'

/** The schemes a page loads (`web-pages.ts`); any other address stays out. */
const LOADED = new Set(['http:', 'https:', 'about:', 'blob:'])

/** Whether `url` is an address a page loads. */
export function webAddress(url: string): boolean {
  try {
    return LOADED.has(new URL(url).protocol)
  } catch {
    return false
  }
}

/** A host on this machine or its network: typed bare, it is a dev server's, reached over http. */
const LOCAL_HOST =
  /^(localhost|127(\.\d{1,3}){3}|0\.0\.0\.0|\[::1\]|[^/:]+\.(local|localhost))(:\d+)?(\/|$)/i
const IP_HOST = /^\d{1,3}(\.\d{1,3}){3}(:\d+)?(\/|$)/
const SCHEMED = /^(https?:\/\/|about:|blob:)/i

/** The address typed text goes to: as written with its scheme, a local host over http, any other
 *  host over https; null for words that are no address (a space, a dotless word, a scheme a page
 *  never loads). */
export function typedAddress(typed: string): string | null {
  const text = typed.trim()
  if (text === '' || /\s/.test(text)) return null
  if (SCHEMED.test(text)) return webAddress(text) ? text : null
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) return null
  const local = LOCAL_HOST.test(text) || IP_HOST.test(text)
  if (!local && !/^[^/:]+\.[^/:]+/.test(text)) return null
  const url = `${local ? 'http' : 'https'}://${text}`
  return webAddress(url) ? url : null
}

/** A page's address as a tab names it before its title comes: its host, else the address. */
export function hostOf(url: string): string {
  try {
    return new URL(url).host || url
  } catch {
    return url
  }
}

/** A size of the Size menu: a device's screen in CSS pixels, by the name a person knows it by. */
export interface NamedSize extends PageSize {
  readonly name: string
}

/** Whether what a page at `url` sends and gets can be read on the way: plain http, but for this
 *  device's own servers, whose words never leave it. */
export function openlySent(url: string): boolean {
  return /^http:/i.test(url) && !onThisDevice(url)
}

/** Whether `url` is a server of the device the window is on. */
export function onThisDevice(url: string): boolean {
  try {
    const { hostname } = new URL(url)
    return /^(localhost|.+\.localhost|127(\.\d+){3}|0\.0\.0\.0|\[::1\])$/i.test(hostname)
  } catch {
    return false
  }
}

/** The size a phone lays a page out at for Desktop Size. */
export const DESKTOP_SIZE: NamedSize = { name: 'Laptop', width: 1280, height: 800 }

/** The sizes a page is laid out at besides its pane's: two phones, a tablet, two screens. */
export const PAGE_SIZES: readonly NamedSize[] = [
  { name: 'Small Phone', width: 375, height: 667 },
  { name: 'Phone', width: 393, height: 852 },
  { name: 'Large Phone', width: 412, height: 915 },
  { name: 'Tablet', width: 768, height: 1024 },
  DESKTOP_SIZE,
  { name: 'Desktop', width: 1440, height: 900 },
]
