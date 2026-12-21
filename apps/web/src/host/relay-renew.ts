/**
 * `POST /v1/renew` with the bearer the app holds (the server's `docs/RELAY.md`, "A page's
 * deadline"): every socket this device opened by a ticket ends at the `exp` of the token its ticket
 * was asked with, so the app asks the relay to move them to the fresh token's `exp` before then.
 * Without it a stream to a computer would close `4401 expired` in the middle of its use, each time
 * a token came to its end. The device is this app's own in the account (`scope`), by its signing
 * key, as its tickets name it.
 */
import type { Scope } from '@localix-code/transport-relay'
import { deviceId, deviceKeys, webCrypto } from '@localix-code/transport-relay'

import type { Fetch } from './account-config.ts'

/** Why the relay did not move the deadline. */
class RenewError extends Error {
  constructor(readonly status: number) {
    super(`the relay's renew answered ${status}`)
  }
}

const HTTP_TIMEOUT_MS = 10_000

/** This app's own device id in the account `scope`. */
export const ownDevice = (scope: Scope): Promise<string> =>
  deviceKeys(webCrypto, scope).then((keys) => deviceId(webCrypto, keys.signing.public))

/** Moves the deadline of `device`'s sockets to `token`'s end; the new one, in unix seconds. */
export async function renewSockets(
  relay: string,
  token: string,
  device: string,
  fetcher: Fetch = (url, init) => fetch(url, init),
): Promise<number> {
  const signal =
    typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(HTTP_TIMEOUT_MS) : undefined
  const answer = await fetcher(`${relay.replace(/\/+$/, '')}/v1/renew`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ device }),
    ...(signal === undefined ? {} : { signal }),
  })
  if (!answer.ok) throw new RenewError(answer.status)
  const read: unknown = await answer.json().catch(() => null)
  const exp = typeof read === 'object' && read !== null ? (read as { exp?: unknown }).exp : null
  if (typeof exp !== 'number' || !Number.isFinite(exp)) throw new RenewError(answer.status)
  return exp
}
