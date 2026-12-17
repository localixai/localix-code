/**
 * The app's own addresses that open a place in its window (TERM-150): the remote access link
 * (`APP_REMOTE_LINK`, `ai.localix.code://settings/remote`), which a browser's page on this computer
 * offers as Open Localix Code, opens Settings › This Computer. The address comes in as every
 * address the app is opened by does (the platform's `returns`: the one it was started by, then
 * each that brings it to the front); a sign-in coming back by the same scheme is the account's
 * (`app-account.ts`), never a place.
 */
import type { SettingsRoute } from '@localix-code/contracts'
import { APP_REMOTE_LINK } from '@localix-code/contracts'

/** Each place an address names, by the address without its query or fragment. */
const PLACES: Readonly<Record<string, SettingsRoute>> = {
  [APP_REMOTE_LINK]: { section: 'computers', machine: null, here: true },
}

/** The place in Settings `url` names; null for an address that names none. */
export function placeOfLink(url: string): SettingsRoute | null {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return null
  }
  return PLACES[`${parsed.protocol}//${parsed.host}${parsed.pathname}`] ?? null
}

/** Opens each place an address the app is opened by names (`open`: Settings at it). */
export function followAppLinks(
  returns: (heard: (url: string) => void) => void,
  open: (settings: SettingsRoute) => void,
): void {
  returns((url) => {
    const place = placeOfLink(url)
    if (place !== null) open(place)
  })
}
