/**
 * Which Localix Account a build signs in to, chosen when the page is built (`LOCALIX_ACCOUNT`,
 * `app/vite.config.ts`), in one place for every host. `local` is the platform run on this
 * computer (localix-platform `scripts/local up`; a phone reaches its `localhost:8787` by `adb
 * reverse`), whose page client takes the browser's local origins and the app's scheme as
 * redirects. With none (a release), every host signs in to Localix ID (id.localix.ai): a browser
 * through Localix Code's session service, the app (the Mac's, the phone's) itself, by its own
 * scheme. The platform's page client takes that scheme as a return address and answers the app's
 * own page: `https://tauri.localhost` on Android, `tauri://localhost` on macOS, where a web view
 * has no `https` origin (the account service and the relay each serve that one origin by name).
 */
import type { AccountConfig } from './account-config.ts'
import { LOCAL_STACK, PLATFORM } from './account-config.ts'

declare const LOCALIX_ACCOUNT: string | undefined

const chosen = typeof LOCALIX_ACCOUNT === 'string' ? LOCALIX_ACCOUNT : ''

/** The account a browser signs in to. */
export const WEB_ACCOUNT: AccountConfig = chosen === 'local' ? LOCAL_STACK : PLATFORM

/** The account the app signs in to (the phone's and the Mac's, by the app's own scheme). */
export const APP_ACCOUNT: AccountConfig = chosen === 'local' ? LOCAL_STACK : PLATFORM

/** Where another device opens the computers of the account this build signs in to (Open on Your
 *  Phone…): the browser's and the app's account are one place, so one page. */
export const OPENS_AT: string = APP_ACCOUNT.page
