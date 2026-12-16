/**
 * The Localix Account of the Web in a browser (TERM-120): the page's own account
 * (`page-account.ts`) through Localix Code's session service (`service-account.ts`, the server's
 * `docs/SESSION.md`), which holds the account's tokens so the page holds none. The service answers
 * under the page's own origin and folder (`serviceBase`: `/auth`, `/code/auth` on the local
 * stand). Sign In leaves this tab for the service at once, after a quick look that it answers,
 * naming the page's own path to come back to; an answer that says the sign-in failed is read once
 * and taken out of the address. Nothing of the session is kept in the browser's storage but the
 * flags of the quiet sign-in (`silent`); the session is the service's cookie.
 */
import { deviceId, deviceKeys, webCrypto } from '@localix-code/transport-relay'

import type { AccountConfig } from './account-config.ts'
import { serviceBase } from './account-config.ts'
import type { PageAccount } from './page-account.ts'
import { pageAccount } from './page-account.ts'
import { serviceWay } from './service-account.ts'
import { carriesSignIn, withoutSignIn } from './service-session.ts'
import { pageAddress } from './sign-in.ts'

/** Whether this browser has signed in to the account (every tab reads it), and whether this tab
 *  already tried a sign-in with nothing shown. Flags alone: nothing of the session is kept. */
const KNOWN = 'localix.web.known'
const TRIED = 'localix.web.silent'

/** The page's sign-in with nothing shown: once a tab, in a browser that signed in before and
 *  did not sign out. A store that cannot be read (private modes) is a browser never seen. */
const silent = {
  may: (): boolean => {
    try {
      return localStorage.getItem(KNOWN) === '1' && sessionStorage.getItem(TRIED) === null
    } catch {
      return false
    }
  },
  tried: (): void => sessionStorage.setItem(TRIED, '1'),
  known: (is: boolean): void => {
    try {
      if (is) localStorage.setItem(KNOWN, '1')
      else localStorage.removeItem(KNOWN)
    } catch {
      // A browser that keeps nothing asks for a press each time.
    }
  },
}

/** Whether the session service answers at all: who is signed in, asked once more. */
const answers = (base: string) => (): Promise<boolean> =>
  fetch(`${base}/session`, { credentials: 'same-origin', cache: 'no-store' }).then(
    (answer) => answer.ok,
    () => false,
  )

/** One `setTimeout` for one due moment (ms on `Date.now`'s clock), never a period. */
const at = (moment: number, run: () => void): (() => void) => {
  const timer = setTimeout(run, Math.max(0, moment - Date.now()))
  return () => clearTimeout(timer)
}

export function webAccount(
  config: AccountConfig,
  refreshed: () => void,
  name: string,
): PageAccount {
  // The page's folder as its base names it: a deep path's page is served with the root's base.
  const page = pageAddress(document.baseURI)
  const base = serviceBase(page)
  const account = pageAccount({
    config,
    way: (hooks) =>
      serviceWay({
        fetch: globalThis.fetch.bind(globalThis),
        base,
        ways: config.ways,
        here: () => location.href,
        home: `${new URL(page).pathname.replace(/\/+$/, '')}/`,
        now: () => Date.now(),
        at,
        device: (scope) =>
          deviceKeys(webCrypto, scope).then((keys) => deviceId(webCrypto, keys.signing.public)),
        hooks,
      }),
    go: (address) => location.assign(address),
    returns: (heard) => heard(location.href),
    isReturn: carriesSignIn,
    refreshed,
    name,
    direct: true,
    probe: answers(base),
    silent,
  })
  // The answer is read once: the gate has it, and the address goes on without it.
  if (carriesSignIn(location.href)) history.replaceState(null, '', withoutSignIn(location.href))
  return account
}
