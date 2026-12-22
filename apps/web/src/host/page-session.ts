/**
 * The session's platform in a page: the browser's randomness and SHA-256, the tab's
 * `sessionStorage` (or the store a host gives: the Mac app's own storage, or the phone app's,
 * kept by its shell, `phone/kept.ts`),
 * `fetch`, the clock and one `setTimeout` for the next refresh's moment (a single due moment,
 * never a period).
 */
import type { AccountConfig } from './account-config.ts'
import type { SessionDeps } from './session.ts'

/** One `setTimeout` for one due moment (ms on `Date.now`'s clock), never a period. */
export const at = (moment: number, run: () => void): (() => void) => {
  const timer = setTimeout(run, Math.max(0, moment - Date.now()))
  return () => clearTimeout(timer)
}

export function pageSessionDeps(
  config: AccountConfig,
  hooks: Pick<SessionDeps, 'refreshed' | 'signedOut'>,
  store: SessionDeps['store'] = sessionStorage,
): SessionDeps {
  return {
    config,
    fetch: (url, init) => fetch(url, init),
    store,
    now: () => Date.now(),
    at,
    random: (bytes) => crypto.getRandomValues(new Uint8Array(bytes)),
    sha256: async (data) =>
      new Uint8Array(await crypto.subtle.digest('SHA-256', data as BufferSource)),
    ...hooks,
  }
}
