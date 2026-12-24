/**
 * The package's checks as a page runs them: bundled by `bun build` for a browser engine
 * (`apps/web/tests/e2e/crypto-engines.e2e.test.ts`, `relay-store.e2e.test.ts`), it puts on the
 * page `relayVectors` (the daemon's interop and trust vectors under the engine's WebCrypto) and
 * `relayStore`, the device and log store for a scope named by an account; and `relayEnroll` and
 * `relayKept`, the page's enrolment at a test relay and what it kept.
 */
import { connect } from '@localix-ai/localixd-sdk'

import { enroll } from '../../src/browser/enroll.ts'
import { syncLog } from '../../src/browser/log-sync.ts'
import { keptRequests } from '../../src/browser/requests.ts'
import { commit, deviceKeys, forgetLog, snapshot } from '../../src/browser/store.ts'
import type { Scope } from '../../src/browser/store.ts'
import { handleOf, webCrypto } from '../../src/browser/webcrypto.ts'
import { hex } from '../../src/protocol/bytes.ts'
import { deviceId } from '../../src/protocol/identity.ts'
import { relayTransport } from '../../src/transport/relay-transport.ts'
import { holdsKeys } from '../../src/trust/state.ts'
import {
  relayAsk,
  relayChanges,
  relayClose,
  relayHeld,
  relayLogKey,
  relayOpen,
  relayRefused,
} from './browser-held.ts'
import type { Rig } from './rig-scope.ts'
import { rigScope } from './rig-scope.ts'
import { runIkVectors } from './ik-vectors.ts'
import { runTrustVectors } from './trust-vectors.ts'
import { runVectors } from './vectors.ts'

const scopeOf = (account: string): Scope => [
  'https://issuer.test',
  account,
  'https://relay.test/relay',
  'localix-web',
]

/** Whether a key's private half can be read out. */
const readable = async (key: CryptoKey) =>
  crypto.subtle.exportKey('pkcs8', key).then(
    () => true,
    () => false,
  )

/** An account's keys, made or kept: their public halves, whether they sign and agree, and
 *  whether either private half can be read out. */
async function keys(account: string): Promise<Record<string, unknown>> {
  const made = await deviceKeys(webCrypto, scopeOf(account))
  const peer = await webCrypto.agreementKey()
  return {
    signing: hex(made.signing.public),
    agreement: hex(made.agreement.public),
    signs: (await webCrypto.sign(made.signing, new Uint8Array(3))).length === 64,
    agrees: (await webCrypto.agree(made.agreement, peer.public)).length === 32,
    readable:
      (await readable(handleOf(made.signing.private))) ||
      (await readable(handleOf(made.agreement.private))),
    extractable:
      handleOf(made.signing.private).extractable || handleOf(made.agreement.private).extractable,
  }
}

/** A request kept for `account` until `until` (epoch ms), read back at `now`: whether it came
 *  back whole, its key still an unextractable handle that agrees; `forget` deletes it first. */
async function request(
  account: string,
  how: { readonly until: number; readonly now: number; readonly forget?: boolean },
): Promise<Record<string, unknown> | null> {
  const scope = scopeOf(account)
  const ephemeral = await webCrypto.agreementKey()
  const rid = Uint8Array.of(...Array.from({ length: 16 }, (_, at) => at))
  const accepted = { signer: 'ab'.repeat(16), eph: new Uint8Array(32), sig: new Uint8Array(64) }
  await keptRequests.write(scope, {
    rid,
    name: 'p',
    ephemeral,
    generation: 1,
    accepted,
    until: how.until,
  })
  if (how.forget === true) await keptRequests.forget(scope)
  const kept = await keptRequests.read(scope, 1, how.now)
  if (kept === null) return null
  const peer = await webCrypto.agreementKey()
  return {
    rid: hex(kept.rid),
    signer: kept.accepted?.signer ?? null,
    same: hex(kept.ephemeral.public) === hex(ephemeral.public),
    agrees: (await webCrypto.agree(kept.ephemeral, peer.public)).length === 32,
    extractable: handleOf(kept.ephemeral.private).extractable,
    readable: await readable(handleOf(kept.ephemeral.private)),
  }
}

/** A commit of `count` one-byte entries from the head `expected` is at; what it says. */
async function grow(
  account: string,
  expected: number,
  count: number,
  seq: number,
): Promise<string> {
  const scope = scopeOf(account)
  const head = { log: 'aa'.repeat(16), seq: BigInt(seq), head: 'bb'.repeat(32) }
  const entries = Array.from({ length: count }, (_, at) => Uint8Array.of(at))
  return commit(scope, { expected, generation: 1, entries, head }).catch((error: unknown) =>
    String(error),
  )
}

async function seen(account: string) {
  const read = await snapshot(scopeOf(account))
  return (
    read && {
      seq: Number(read.head.seq),
      revision: read.head.revision,
      entries: read.entries.length,
    }
  )
}

/** Starts the page's enrolment; its step, the code it shows and how it ends land on `relayEnrolment`,
 *  and `relayGiveUp` gives it up as a person would. */
function relayEnroll(rig: Rig): void {
  const progress: {
    step: string
    code: string | null
    ended: string | null
    failed: string | null
  } = {
    step: 'started',
    code: null,
    ended: null,
    failed: null,
  }
  const giveUp = new AbortController()
  Object.assign(globalThis, { relayEnrolment: progress, relayGiveUp: () => giveUp.abort() })
  const reach = { relay: rig.relay, token: rig.token }
  const show = (code: number) => {
    progress.code = String(code).padStart(6, '0')
  }
  const asking = () => {
    progress.step = 'asking'
  }
  const { signal } = giveUp
  const ask = { reach, scope: rigScope(rig), name: 'Test browser', asking, show, signal }
  enroll(webCrypto, ask).then(
    (ended) => {
      progress.ended = ended
    },
    (error: unknown) => {
      progress.failed = String(error)
    },
  )
}

/** The page starts its copy of the rig's account's log over, as a person may after a conflict. */
const relayStartOver = (rig: Rig): Promise<void> => forgetLog(rigScope(rig))

/** The page's kept device for the rig's account: its key ids and the log it holds. */
async function relayKept(rig: Rig) {
  const read = await snapshot(rigScope(rig))
  return (
    read && {
      id: await deviceId(webCrypto, read.keys.signing.public),
      signing: hex(read.keys.signing.public),
      agreement: hex(read.keys.agreement.public),
      seq: Number(read.head.seq),
      entries: read.entries.length,
    }
  )
}

/** The SDK connected to the rig's machine through the relay: what `initialize` said of the
 *  daemon, and whether the session and project lists came back. */
const relayConnect = (rig: Rig) => connectTo(rig, null)

/** The same, trying the machine's own port first (`rig.local`, or another `address`): a page on
 *  the machine's own computer reaches it with no relay between. */
const localConnect = (rig: Rig, address?: string) => connectTo(rig, address ?? rig.local)

async function connectTo(rig: Rig, local: string | null): Promise<Record<string, unknown>> {
  const target = {
    reach: { relay: rig.relay, token: rig.token },
    scope: rigScope(rig),
    machine: rig.machine,
    local,
  }
  const connection = await connect({
    transport: relayTransport(webCrypto, target),
    client: { name: 'localix-web-test', version: '0.0.0' },
    handlers: {
      'session/request_permission': () => Promise.resolve({ outcome: { outcome: 'cancelled' } }),
    },
  })
  try {
    const sessions = await connection.acp.request('session/list', {})
    const projects = await connection.localix?.request('_ai.localix/projects/list', {})
    return {
      machine: connection.localix?.daemon.machine ?? null,
      protocol: connection.localix?.protocol ?? null,
      sessions: Array.isArray(sessions.sessions),
      projects: Array.isArray(projects?.projects),
    }
  } finally {
    connection.close()
  }
}

/** 64 KB of text that does not pack. */
const noise = (): string => hex(crypto.getRandomValues(new Uint8Array(32_768)))

/** A request of `bytes` that do not pack, sent to the rig's machine: what was told to wait as it
 *  went, until it was answered. */
async function relayLong(rig: Rig, bytes: number): Promise<number[]> {
  const left: number[] = []
  const connection = await connect({
    transport: relayTransport(webCrypto, {
      reach: { relay: rig.relay, token: rig.token },
      scope: rigScope(rig),
      machine: rig.machine,
      local: null,
      leaving: (waits) => left.push(waits),
    }),
    client: { name: 'localix-web-test', version: '0.0.0' },
    handlers: {
      'session/request_permission': () => Promise.resolve({ outcome: { outcome: 'cancelled' } }),
    },
  })
  try {
    left.length = 0
    const pad = Array.from({ length: Math.ceil(bytes / 65_536) }, noise).join('')
    await connection.acp.request('session/list', { _meta: { pad } })
    return left
  } finally {
    connection.close()
  }
}

/** What the page is in the rig's account by its log read again: a member, removed, or neither. */
async function relayStanding(rig: Rig): Promise<string> {
  const scope = rigScope(rig)
  const { signing, agreement } = await deviceKeys(webCrypto, scope)
  const { state } = await syncLog(webCrypto, { relay: rig.relay, token: rig.token }, scope)
  if (state && holdsKeys(state, signing.public, agreement.public)) return 'member'
  const id = await deviceId(webCrypto, signing.public)
  return state?.removed.has(id) ? 'removed' : 'unenrolled'
}

Object.assign(globalThis, {
  relayAsk,
  relayChanges,
  relayClose,
  relayConnect,
  localConnect,
  relayHeld,
  relayLogKey,
  relayOpen,
  relayRefused,
  relayStanding,
  relayEnroll,
  relayKept,
  relayLong,
  relayStartOver,
  relayVectors: async () => {
    const { results, facts } = await runVectors(webCrypto)
    const ik = await runIkVectors(webCrypto)
    return { results: { ...results, ...(await runTrustVectors(webCrypto)), ...ik }, facts }
  },
  relayStore: { keys, grow, seen, request },
})
