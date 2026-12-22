/**
 * The account's computers as the relay lists them, for a page that holds its own token (the app
 * on the Mac and the phone): `GET /v1/computers`, every machine of the account on its link or
 * away, read at the edge by contracts' `readComputers`, and watched (`?wait=<revision>`, held by
 * the relay until the list changes); and `DELETE /v1/computers/<device>`, one
 * that is not connected taken off the list (the server's `docs/RELAY.md`, "Computers"). The Web
 * in a browser asks the same of its session service (`service-account.ts`).
 */
import type { Computer } from '@localix-code/contracts'
import { readComputers } from '@localix-code/contracts'
import {
  combineSignal,
  HTTP_TIMEOUT_MS,
  seenOf,
  timeoutSignal,
  WATCH_TIMEOUT_MS,
  watchQuery,
} from '@localix-code/transport-relay'

import type { Fetch } from './account-config.ts'
import type { Watched } from './account-port.ts'

/** Why the list could not be read, or a computer not taken off it. */
export class ComputersError extends Error {
  constructor(readonly status: number) {
    super(`the relay's computers answered ${status}`)
  }
}

const at = (relay: string, path: string): string => `${relay.replace(/\/+$/, '')}${path}`

/** The account's computers, asked of `relay` with `token`. */
export async function accountComputers(
  relay: string,
  token: string,
  fetcher: Fetch = (url, init) => fetch(url, init),
): Promise<readonly Computer[]> {
  const signal = timeoutSignal()
  const answer = await fetcher(at(relay, '/v1/computers'), {
    headers: { authorization: `Bearer ${token}` },
    cache: 'no-store',
    ...(signal === undefined ? {} : { signal }),
  })
  const computers = answer.ok ? readComputers(await answer.text()) : null
  if (computers === null) throw new ComputersError(answer.status)
  return computers
}

/** The account's computers read now with their revision (`wait` null), or held by the relay
 *  until they change from `wait`; a refusal throws. */
export async function seenComputers(
  relay: string,
  token: string,
  ask: { readonly wait: string | null; readonly signal: AbortSignal },
  fetcher: Fetch = (url, init) => fetch(url, init),
): Promise<Watched> {
  const { wait, signal } = ask
  const bound = combineSignal(signal, wait === null ? HTTP_TIMEOUT_MS : WATCH_TIMEOUT_MS)
  try {
    const answer = await fetcher(at(relay, `/v1/computers${watchQuery(wait)}`), {
      headers: { authorization: `Bearer ${token}` },
      cache: 'no-store',
      signal: bound.signal,
    })
    const seen = await seenOf(answer, wait)
    if (seen.text === null) return { computers: null, revision: seen.revision }
    const computers = readComputers(seen.text)
    if (computers === null) throw new ComputersError(answer.status)
    return { computers, revision: seen.revision }
  } finally {
    bound.clear()
  }
}

/** Takes `device` off the account's list: `removed`, or `linked` while it holds its link. */
export async function forgetComputer(
  relay: string,
  token: string,
  device: string,
  fetcher: Fetch = (url, init) => fetch(url, init),
): Promise<'removed' | 'linked'> {
  const signal = timeoutSignal()
  const answer = await fetcher(at(relay, `/v1/computers/${device}`), {
    method: 'DELETE',
    headers: { authorization: `Bearer ${token}` },
    ...(signal === undefined ? {} : { signal }),
  })
  if (answer.status === 409) return 'linked'
  if (!answer.ok) throw new ComputersError(answer.status)
  return 'removed'
}
