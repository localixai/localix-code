/**
 * The account's computers as the relay lists them, for a page that holds its own token (the app
 * on the Mac and the phone): `GET /v1/computers`, every machine of the account on its link or
 * away, read at the edge by contracts' `readComputers`; and `DELETE /v1/computers/<device>`, one
 * that is not connected taken off the list (the server's `docs/RELAY.md`, "Computers"). The Web
 * in a browser asks the same of its session service (`service-account.ts`).
 */
import type { Computer } from '@localix-code/contracts'
import { isDeviceId, readComputers } from '@localix-code/contracts'

import type { Fetch } from './account-config.ts'

/** Why the list could not be read, or a computer not taken off it. */
export class ComputersError extends Error {
  constructor(readonly status: number) {
    super(`the relay's computers answered ${status}`)
  }
}

/** Whether `id` is a device id: 32 lower-case hex characters, however a host was told it. */
export const isDevice = isDeviceId

const at = (relay: string, path: string): string => `${relay.replace(/\/+$/, '')}${path}`

/** The account's computers, asked of `relay` with `token`. */
export async function accountComputers(
  relay: string,
  token: string,
  fetcher: Fetch = (url, init) => fetch(url, init),
): Promise<readonly Computer[]> {
  const answer = await fetcher(at(relay, '/v1/computers'), {
    headers: { authorization: `Bearer ${token}` },
    cache: 'no-store',
  })
  const computers = answer.ok ? readComputers(await answer.text()) : null
  if (computers === null) throw new ComputersError(answer.status)
  return computers
}

/** Takes `device` off the account's list: `removed`, or `linked` while it holds its link. */
export async function forgetComputer(
  relay: string,
  token: string,
  device: string,
  fetcher: Fetch = (url, init) => fetch(url, init),
): Promise<'removed' | 'linked'> {
  const answer = await fetcher(at(relay, `/v1/computers/${device}`), {
    method: 'DELETE',
    headers: { authorization: `Bearer ${token}` },
  })
  if (answer.status === 409) return 'linked'
  if (!answer.ok) throw new ComputersError(answer.status)
  return 'removed'
}
