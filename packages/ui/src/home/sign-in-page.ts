/**
 * Where a sign-in to the Localix Account opens (`lib/open-page.ts`). The
 * sign-in in a browser this window began opens its page as soon as localixd gives it: localixd
 * opens no browser of its own, so Sign In is one press, never Sign In and then a menu. A sign-in
 * begun elsewhere (another client of the machine) opens nothing here.
 */
import { useEffect } from 'react'

import type { UiHost } from '../host.tsx'
import { openPage } from '../lib/open-page.ts'

/** A sign-in in a browser asked from this window whose page has not opened yet. */
let begun = false

/** Begins a sign-in, `how`: in a browser, its page opens here once localixd gives it. */
export function beginSignIn(host: Pick<UiHost, 'post'>, how: 'browser' | 'code'): void {
  begun = how === 'browser'
  host.post({ type: 'account.signin', how })
}

/** Opens the page of the sign-in this window began, once, as soon as localixd gives its `url`
 *  (drawn while the account is signing in). */
export function useSignInPage(url: string | null): void {
  useEffect(() => {
    if (url === null || !begun) return
    begun = false
    openPage(url)
  }, [url])
}
