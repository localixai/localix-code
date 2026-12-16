/**
 * The app with its own localixd (`this-machine`, the Mac app now) lets its own page into the account (TERM-122, "without the CLI", scenarios 1 and 2):
 * the page asks to join the account's log, and the Mac's own localixd, a device of the log, sees
 * the request; both ends are this one app, so it approves it itself with the code the page shows
 * (`_ai.localix/trust/approve`), and the person is shown nothing. Only a request by this page's
 * own name that is ready for its code is approved, and only while one such waits, so another
 * device's request is never answered here.
 */
import type { Intent, JoinRequestView } from '@localix-code/contracts'
import type { PageStore } from '@localix-code/ui'

import type { GateView } from './account-gate.ts'

/** What the Mac app's page is called in the account's log. */
export const MAC_PAGE = 'Localix Code on a Mac'

/** The request to approve with `code`: this page's own, by its name, ready; null when there is
 *  none, or more than one that could be. */
export function ownRequest(
  requests: readonly JoinRequestView[],
  name: string,
  code: number | null,
): { readonly rid: string; readonly code: string } | null {
  if (code === null) return null
  const mine = requests.filter((request) => request.name === name && request.ready)
  const [only] = mine
  return mine.length === 1 && only ? { rid: only.rid, code: String(code).padStart(6, '0') } : null
}

/** Approves this page's own request on the Mac's localixd, once, when both ends are known. */
export function followOwnApproval(
  store: PageStore,
  gate: { readonly view: () => GateView; readonly subscribe: (heard: () => void) => () => void },
  name: string,
  act: (intent: Intent) => void,
): void {
  const done = new Set<string>()
  const check = () => {
    const view = gate.view()
    const code = view.at === 'enrol' ? view.code : null
    const own = ownRequest(store.snapshot().view.account.requests, name, code)
    if (own === null || done.has(own.rid)) return
    done.add(own.rid)
    act({ type: 'device.approve', rid: own.rid, code: own.code, role: null })
  }
  store.subscribe(check)
  gate.subscribe(check)
  check()
}
