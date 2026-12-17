/**
 * Remote access of the computer a window runs on (TERM-150): whether the account's other devices
 * reach it, turned on and off on the computer itself, and what its link is doing, in kinds a
 * screen can word. localixd says both on the sign-in's snapshot (`_ai.localix/auth/status`,
 * `auth/changed`: `remote`, `link`); only a client on that computer may change it
 * (`_ai.localix/remote/set`). The address a phone opens to reach it is the product's own page.
 */

/** What the link to the relay is doing: up; up, but the relay predates admitting the account's
 *  devices (only devices let in before reach it until the relay is updated); being dialled; or
 *  none held (remote access off, signed out, refused). A word localixd says that is not here reads
 *  as `offline`. */
export const REMOTE_LINKS = ['connected', 'unsupported', 'connecting', 'offline'] as const
export type RemoteLink = (typeof REMOTE_LINKS)[number]

/** Remote access as the computer last said it. */
export interface RemoteAccessView {
  readonly on: boolean
  readonly link: RemoteLink
}

/** Where a person opens their computers from another device: what "Open on Your Phone" shows,
 *  and the only thing its QR code holds. */
export const REMOTE_ADDRESS = 'https://code.localix.ai'

/** The address that opens Localix Code on this computer at Settings › This Computer, the Mac
 *  app's own scheme: what a browser's page on the same computer offers as Open Localix Code. */
export const APP_REMOTE_LINK = 'ai.localix.code://settings/remote'
