/**
 * The Localix Account of the Web in a browser (TERM-120): the page's own account
 * (`page-account.ts`) with a tab's edges. Sign In leaves this tab for the account service at once
 * (its own page offers GitHub and Google), after a quick look that it answers; the answer comes
 * back to the page's own address (its origin and folder: `/code/` where the platform serves the
 * Web, `pageAddress`), and the page goes back to the address it left from (`BACK`), the
 * answer taken out of it. The session is the tab's (`sessionStorage`, `session.ts`).
 */
import type { AccountConfig } from './account-config.ts'
import type { PageAccount } from './page-account.ts'
import { pageAccount } from './page-account.ts'
import { carriesAnswer, pageAddress, withoutReturn } from './sign-in.ts'

/** Where the page was when it left to sign in. */
const BACK = 'localix.web.back'

/** Whether this browser has signed in to the account (every tab reads it), and whether this tab
 *  already tried a sign-in with nothing shown. Flags alone: no token is kept past the tab. */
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

/** Whether the account service answers at all: its discovery document, read opaquely. */
const answers = (issuer: string) => (): Promise<boolean> =>
  fetch(`${issuer}/.well-known/openid-configuration`, { mode: 'no-cors', cache: 'no-store' }).then(
    () => true,
    () => false,
  )

export function webAccount(
  config: AccountConfig,
  refreshed: () => void,
  name: string,
): PageAccount {
  const account = pageAccount({
    config,
    origin: pageAddress(location.href),
    go: (address) => {
      sessionStorage.setItem(BACK, location.href)
      location.assign(address)
    },
    returns: (heard) => heard(location.href),
    isReturn: carriesAnswer,
    store: sessionStorage,
    refreshed,
    name,
    direct: true,
    probe: answers(config.issuer),
    silent,
  })
  // The answer is read once: the address goes back to where the page was, the answer out of it.
  if (carriesAnswer(location.href)) {
    const back = sessionStorage.getItem(BACK)
    const same = back !== null && new URL(back).origin === location.origin
    history.replaceState(null, '', same ? withoutReturn(back) : withoutReturn(location.href))
    sessionStorage.removeItem(BACK)
  }
  return account
}
