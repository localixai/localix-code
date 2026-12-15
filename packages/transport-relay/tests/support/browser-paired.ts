/**
 * The pairing with this computer's own localixd as a page runs it (`browser/pair.ts`,
 * `transport/paired-transport.ts`), for `apps/web/tests/e2e/rig/relay-paired.e2e.test.ts`:
 * `pairedPair` pairs by a code and says how it ended, `pairedConnect` connects through the SDK on
 * the pinned key and says what the daemon told, `pairedKept` whether a pairing is kept.
 */
import { connect } from '@localix-ai/localixd-sdk'

import { PairError, pairThisComputer } from '../../src/browser/pair.ts'
import { pairings } from '../../src/browser/paired.ts'
import { webCrypto } from '../../src/browser/webcrypto.ts'
import { pairedTransport } from '../../src/transport/paired-transport.ts'

/** Pairs with the daemon at `address` by `code`: `paired`, or the failure's kind. */
async function pairedPair(address: string, code: string): Promise<string> {
  try {
    await pairThisComputer(webCrypto, { address, code, name: 'Test page' })
    return 'paired'
  } catch (error) {
    return error instanceof PairError ? error.failure : String(error)
  }
}

/** Connects on the pinned key and lists sessions and projects; or why the end came. */
async function pairedConnect(address: string): Promise<Record<string, unknown>> {
  const paired = (await pairings()).find((one) => one.address === address)
  if (!paired) return { failed: 'no pairing' }
  try {
    const connection = await connect({
      transport: pairedTransport(webCrypto, paired),
      client: { name: 'localix-web-test', version: '0.0.0' },
      handlers: {
        'session/request_permission': () => Promise.resolve({ outcome: { outcome: 'cancelled' } }),
      },
      timeoutMs: 10_000,
    })
    try {
      const sessions = await connection.acp.request('session/list', {})
      const projects = await connection.localix?.request('_ai.localix/projects/list', {})
      return {
        protocol: connection.localix?.protocol ?? null,
        sessions: Array.isArray(sessions.sessions),
        projects: Array.isArray(projects?.projects),
      }
    } finally {
      connection.close()
    }
  } catch (error) {
    return { failed: String(error) }
  }
}

const pairedKept = async (address: string): Promise<boolean> =>
  (await pairings()).some((one) => one.address === address)

export const paired = { pairedPair, pairedConnect, pairedKept }
