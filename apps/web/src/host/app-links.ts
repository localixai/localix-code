/**
 * The app's own addresses that open a place in its window: the remote access link (TERM-150,
 * `APP_REMOTE_LINK`, `ai.localix.code://settings/remote`), which a browser's page on this computer
 * offers as Open Localix Code, opens Settings › This Computer; the small window's own opens the languages that can be spoken
 * (`ai.localix.code://settings/voice`); the two the menu of a phone's app icon opens it by, a new session (`ai.localix.code://new`) and one of the last chats, by the
 * window's own address (`appLinkOf`). The address comes in as every address the app is opened by
 * does (the platform's `returns`: the one it was started by, then each that brings it to the
 * front); a sign-in coming back by the same scheme is the account's (`app-account.ts`), never a
 * place. Any app or page may open one, so a link only shows a place: it says and sends nothing.
 */
import type { SettingsRoute, WindowRoute } from '@localix-code/contracts'
import { APP_REMOTE_LINK, readRoute, writeRoute } from '@localix-code/contracts'

/** What each kind of link opens; one the window has no way to open is left out. */
export interface AppOpens {
  /** Settings at a place in it. */
  readonly settings?: (at: SettingsRoute) => void
  readonly newSession?: () => void
  /** The window's own place: a machine, its project, a chat of it. */
  readonly window?: (at: WindowRoute) => void
}

const WINDOW = 'ai.localix.code://window'

/** The link that opens the window at `route`. */
export const appLinkOf = (route: WindowRoute): string => `${WINDOW}${writeRoute(route)}`

/** What each address opens, by the address without its query or fragment. */
const LINKS: Readonly<Record<string, (opens: AppOpens, fragment: string) => void>> = {
  [APP_REMOTE_LINK]: ({ settings }) =>
    settings?.({ section: 'computers', machine: null, here: true }),
  // Other languages, where a voice has none yet in the small window.
  'ai.localix.code://settings/voice': ({ settings }) =>
    settings?.({ section: 'voice', machine: null, here: false }),
  // The one the launcher's own shortcut opens (`res/xml/shortcuts.xml`).
  'ai.localix.code://new': ({ newSession }) => newSession?.(),
  [WINDOW]: ({ window }, fragment) => {
    const route = readRoute(fragment)
    if (route !== null) window?.(route)
  },
}

/** Opens what `url` names; nothing for an address that names no place. */
export function openAppLink(url: string, opens: AppOpens): void {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return
  }
  LINKS[`${parsed.protocol}//${parsed.host}${parsed.pathname}`]?.(opens, parsed.hash)
}

/** Opens each place an address the app is opened by names. */
export function followAppLinks(
  returns: (heard: (url: string) => void) => void,
  opens: AppOpens,
): void {
  returns((url) => openAppLink(url, opens))
}
