/**
 * Which Localix Account a build signs in to, chosen when the page is built (`LOCALIX_ACCOUNT`,
 * `app/vite.config.ts`), in one place for every host. `local` is the platform run on this
 * computer (localix-platform `scripts/local up`; a phone reaches its `localhost:8787` by `adb
 * reverse`), whose page client takes the browser's local origins and the app's scheme as
 * redirects. With none (a release), a browser signs in to Localix ID (id.localix.ai) through
 * Localix Code's session service, and the app (the Mac's, the phone's) offers no account of its
 * own: the Mac's page has the origin `tauri://localhost`, which neither the account service nor
 * the relay serves a page from (each takes `https` origins, and `http` on a loopback host), so
 * its sign-in would be refused there. The Mac reaches the account through its own localixd,
 * which signs in itself (Settings' Localix Account).
 */
import type { AccountConfig } from './account-config.ts'
import { LOCAL_STACK, PLATFORM } from './account-config.ts'

declare const LOCALIX_ACCOUNT: string | undefined

const chosen = typeof LOCALIX_ACCOUNT === 'string' ? LOCALIX_ACCOUNT : ''

/** The account a browser signs in to. */
export const WEB_ACCOUNT: AccountConfig = chosen === 'local' ? LOCAL_STACK : PLATFORM

/** The account the app signs in to (the phone's and the Mac's, by the app's own scheme); none
 *  where the platform has no client for it. */
export const APP_ACCOUNT: AccountConfig | null = chosen === 'local' ? LOCAL_STACK : null
