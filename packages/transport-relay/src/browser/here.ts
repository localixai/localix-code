/**
 * Which machine of the account runs on this computer (localixd `docs/link.md`, "The same stream on
 * this machine", "Opening: IK"): the one whose key opens message 1 on this computer's loopback
 * port. Each machine of the account's log is tried in turn with its own key, as a stream to it
 * would open: a daemon that holds another key closes `4400 key_mismatch` at once; any other end
 * (its message 2, or a refusal of this page's key, which only that key's holder can say) means it
 * is the one. Nothing answering on the port means none is. The socket is closed right after, and
 * a machine found not to be here is remembered as such (`notHere`), so its streams go straight
 * through the relay. A machine that admits every device of its account (TERM-150) is knocked on
 * with the key the relay lists for it, opening alone as its streams do, with no log read.
 */
import type { Crypto } from '../crypto/port.ts'
import { IK_HEADER, beginIk, ikPrologue } from '../noise/ik.ts'
import { concat, unbase64url } from '../protocol/bytes.ts'
import type { Log } from '../trust/log.ts'
import { byAccount, byLog } from '../trust/payload.ts'
import { Dialled } from '../channels/dialled.ts'
import { utf8 } from '../protocol/bytes.ts'
import { KEY_MISMATCH, notHere, reachLocal } from './local.ts'
import { syncLog } from './log-sync.ts'
import type { Reach } from './relay.ts'
import type { Scope } from './store.ts'
import { deviceKeys } from './store.ts'

/** What the probe opens with: a page's `initialize`, as a stream would carry it. */
const INITIALIZE = JSON.stringify({
  jsonrpc: '2.0',
  id: 0,
  method: 'initialize',
  params: { protocolVersion: 1, clientCapabilities: {} },
})

export interface HereAsk {
  readonly reach: Reach
  readonly scope: Scope
  /** This computer's port: `LOCAL_ADDRESS`, or the one a page was told. */
  readonly address: string
  /** The account's machines, by device id, in the order to try them. */
  readonly machines: readonly string[]
  /** The Noise keys (base64url) the relay lists for the machines that admit by the account, by
   *  device id; the rest are knocked on with the log's. */
  readonly listed?: Readonly<Record<string, string>>
}

/** What one knock on this computer's port says of a machine: nothing answers there, another
 *  machine's daemon does (`4400 key_mismatch`), or this machine's own does. */
export type Knock = 'absent' | 'elsewhere' | 'here'

/** The first of `machines` whose knock says it is here; none once the port does not answer. */
export async function firstHere(
  machines: readonly string[],
  knock: (id: string) => Promise<Knock | null>,
): Promise<string | null> {
  for (const id of machines) {
    const said = await knock(id)
    if (said === 'absent') return null
    if (said === 'here') return id
    if (said === 'elsewhere') notHere(id)
  }
  return null
}

/** How long a loopback knock waits for the daemon's handshake reply before giving up. */
const ANSWER_MS = 3_000

const nextWithin = <T>(wait: Promise<T>, ms: number): Promise<T | null> => {
  let timer: ReturnType<typeof setTimeout> | undefined
  return Promise.race([
    wait,
    new Promise<null>((done) => {
      timer = setTimeout(() => done(null), ms)
    }),
  ]).finally(() => clearTimeout(timer))
}
/** The key a machine is knocked on with and what message 1 carries; null when there is none. */
function knockWith(id: string, ask: HereAsk, log: Log | null) {
  const listed = ask.listed?.[id]
  if (listed !== undefined) {
    const noise = unbase64url(listed)
    return noise?.length === 32 ? { noise, params: byAccount(null).params } : null
  }
  const machine = log?.state?.devices.get(id)
  // Not a device of the log as this page holds it: nothing to knock with.
  if (log === null || machine === undefined) return null
  return { noise: machine.record.noise, params: byLog(log.head).params }
}

export async function machineHere(crypto: Crypto, ask: HereAsk): Promise<string | null> {
  const keys = await deviceKeys(crypto, ask.scope)
  const someByLog = ask.machines.some((id) => ask.listed?.[id] === undefined)
  const log = someByLog ? await syncLog(crypto, ask.reach, ask.scope) : null
  return firstHere(ask.machines, async (id): Promise<Knock | null> => {
    const knock = knockWith(id, ask, log)
    if (knock === null) return null
    const frames = await reachLocal(ask.address)
    if (frames === null) return 'absent'
    const start = {
      local: keys.agreement,
      remote: knock.noise,
      ephemeral: await crypto.agreementKey(),
      prologue: ikPrologue(),
    }
    const { payload } = await Dialled.open(crypto, knock.params, utf8(INITIALIZE))
    const { first, awaiting } = await beginIk(crypto, start, payload)
    frames.socket.send(concat(Uint8Array.of(IK_HEADER), first).slice())
    const reply = await nextWithin(frames.next(), ANSWER_MS)
    frames.socket.close(1000)
    if (reply !== null) {
      if (!(reply instanceof Uint8Array)) return 'elsewhere'
      return awaiting.finish(reply).then(
        () => 'here',
        () => 'elsewhere',
      )
    }
    const code = frames.closed()
    if (code === KEY_MISMATCH) return 'elsewhere'
    return code !== null && code >= 4401 && code < 4500 ? 'here' : 'absent'
  })
}
