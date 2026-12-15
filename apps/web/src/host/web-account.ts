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
