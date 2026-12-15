/**
 * Which Localix Account a build signs in to, chosen when the page is built (`LOCALIX_ACCOUNT`,
 * `app/vite.config.ts`), in one place for every host. `local` is the platform run on this
 * computer (localix-platform `scripts/local up`; a phone reaches its `localhost:8787` by `adb
 * reverse`), whose page client takes the browser's local origins and the app's scheme as
 * redirects. With none, a browser signs in to Localix ID (id.localix.ai), and the
 * phone app offers no account: the production platform has no client for the app yet.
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
