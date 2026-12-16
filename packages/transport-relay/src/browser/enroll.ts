/**
 * The page enrolls in its account's log (TERM-118, the plan's 3.4): its log caught up first, a
 * socket to `/v1/enroll` admitted by its key, the newcomer machine (`trust/newcomer.ts`) fed the
 * relay's frames and one timer for its next due moment, the code shown to the person, and on
 * `done` the log read again: the page has joined only once the log it checked holds its own two
 * keys. The machine writes the entry before it says `done`, so one read is enough; nothing asks
 * on a period.
 */
import type { Crypto } from '../crypto/port.ts'
import { Conflict } from '../trust/log.ts'
import type { Log } from '../trust/log.ts'
import type { Enrolled } from '../core/device.ts'
import type { Frame } from '../trust/frames.ts'
import { readFrame, writeFrame } from '../trust/frames.ts'
import type { Out } from '../trust/newcomer.ts'
import { Newcomer } from '../trust/newcomer.ts'
import { syncLog } from './log-sync.ts'
import type { Frames, Heard, Reach } from './relay.ts'
import { admitted } from './admit.ts'
import type { Scope } from './store.ts'
import { deviceKeys } from './store.ts'

export interface EnrollAsk {
  readonly reach: Reach
  readonly scope: Scope
  readonly name: string
  /** The request is going out: this device is not in the log yet, and a device of the account is
   *  asked now. Not called for a device the log already holds. */
  readonly asking?: () => void
  /** The code to show the person, to type on the machine. */
  readonly show: (code: number) => void
  /** The person gave up: the request is cancelled at whatever step it stands. */
  readonly signal?: AbortSignal
}

const holds = (log: Log, sign: Uint8Array, noise: Uint8Array) =>
  [...(log.state?.devices.values() ?? [])].some(
    ({ record }) => record.sign.join() === sign.join() && record.noise.join() === noise.join(),
  )

/** The clock's word: the newcomer's due moment passed before a frame came. */
const DUE = Symbol('due')
/** The person's word: they gave up. */
const GAVE_UP = Symbol('gave up')

type Next = Heard | null | typeof DUE | typeof GAVE_UP

function gaveUp(signal: AbortSignal | undefined): Promise<typeof GAVE_UP> | null {
  if (!signal) return null
  if (signal.aborted) return Promise.resolve(GAVE_UP)
  return new Promise((done) =>
    signal.addEventListener('abort', () => done(GAVE_UP), { once: true }),
  )
}

/** The next frame (null once the socket closed), `DUE` once `at` (ms on the page's clock)
 *  passes, or `GAVE_UP` once the person gives up, whichever comes first. */
function nextOrDue(frames: Frames, at: number | null, signal?: AbortSignal): Promise<Next> {
  const waits: Promise<Next>[] = [frames.next()]
  const given = gaveUp(signal)
  if (given) waits.push(given)
  let timer: ReturnType<typeof setTimeout> | undefined
  if (at !== null) {
    waits.push(
      new Promise<typeof DUE>((done) => {
        timer = setTimeout(() => done(DUE), Math.max(0, at - performance.now()))
      }),
    )
  }
  return Promise.race(waits).finally(() => clearTimeout(timer))
}

type Carry = { readonly frames: Frames; readonly show: (code: number) => void }

/** Each out carried out: how the enrolment ended, or null while it goes on. */
const CARRY: {
  readonly [K in Out['kind']]: (out: Extract<Out, { kind: K }>, to: Carry) => Enrolled | null
} = {
  send: (out, to) => (to.frames.socket.send(writeFrame(out.frame)), null),
  show: (out, to) => (to.show(out.code), null),
  joined: () => 'joined',
  impostor: () => null,
  ended: (out) => out.reason,
}

function carry(outs: readonly Out[], to: Carry): Enrolled | null {
  for (const out of outs) {
    const ended = (CARRY[out.kind] as (out: Out, to: Carry) => Enrolled | null)(out, to)
    if (ended !== null) return ended
  }
  return null
}

/** Whether an out settles the enrolment. */
const SETTLES: Readonly<Record<Out['kind'], boolean>> = {
  send: false,
  show: false,
  joined: true,
  impostor: false,
  ended: true,
}

/** One frame or due moment heard: the outs it gives, and the log as now checked. */
async function step(
  crypto: Crypto,
  ask: EnrollAsk,
  at: { readonly newcomer: Newcomer; readonly log: Log; readonly next: Next },
): Promise<{ outs: Out[]; log: Log } | Enrolled> {
  const { newcomer, next } = at
  if (next === DUE) return { outs: newcomer.due(performance.now()), log: at.log }
  if (next === GAVE_UP) return { outs: newcomer.cancel(), log: at.log }
  if (next === null) return closedEarly(crypto, ask, newcomer)
  // The enrolment's socket carries text alone.
  const read = typeof next === 'string' ? readFrame(next) : null
  if (!read) return 'closed'
  const outs = await newcomer.heard(performance.now(), read.frame, approverOf(at.log, read.frame))
  if (read.frame.step !== 'done') return { outs, log: at.log }
  // The machine wrote the entry before it said `done`: one read of the log settles it.
  const log = await syncLog(crypto, ask.reach, ask.scope)
  const all = [...outs, ...(log.state ? newcomer.logGrew(log.state) : [])]
  return all.some((out) => SETTLES[out.kind]) ? { outs: all, log } : 'not_in_log'
}

/**
 * The socket closed with no word from the newcomer's side: a `done` may have been lost after the
 * machine wrote the entry. One read of the log settles it: joined only if it holds the page.
 */
async function closedEarly(crypto: Crypto, ask: EnrollAsk, newcomer: Newcomer): Promise<Enrolled> {
  const log = await syncLog(crypto, ask.reach, ask.scope)
  const joined = log.state ? newcomer.logGrew(log.state).some((out) => SETTLES[out.kind]) : false
  return joined ? 'joined' : 'closed'
}

/**
 * The page enrols, one tab at a time per device: a second tab waits for the first and then finds
 * itself a member already, or asks in its turn. Web Locks hold this across the origin's tabs;
 * an engine without them fails rather than ask twice.
 */
export function enroll(crypto: Crypto, ask: EnrollAsk): Promise<Enrolled> {
  const locks = globalThis.navigator?.locks
  if (!locks)
    return Promise.reject(new Error('no Web Locks: one request per device cannot be held'))
  return locks.request(`localix-enroll ${JSON.stringify(ask.scope)}`, () =>
    enrollAlone(crypto, ask),
  )
}

async function enrollAlone(crypto: Crypto, ask: EnrollAsk): Promise<Enrolled> {
  const keys = await deviceKeys(crypto, ask.scope)
  const { signing, agreement } = keys
  let log = await syncLog(crypto, ask.reach, ask.scope)
  if (!log.state) throw new Conflict('shorter')
  if (holds(log, signing.public, agreement.public)) return 'joined'
  ask.asking?.()
  const frames = await admitted(crypto, ask.reach, {
    path: '/v1/enroll',
    purpose: { purpose: 'enroll' },
    key: signing,
  })
  const rid = globalThis.crypto.getRandomValues(new Uint8Array(16))
  const device = { key: signing, noise: agreement.public, name: ask.name, platform: 'browser' }
  const start = {
    now: performance.now(),
    rid,
    device,
    log: log.state.log,
    ephemeral: await crypto.agreementKey(),
  }
  const [newcomer, first] = await Newcomer.start(crypto, start)
  let outs: Out[] = [first]
  try {
    for (;;) {
      const ended = carry(outs, { frames, show: ask.show })
      if (ended !== null) return ended
      const next = await nextOrDue(frames, newcomer.nextDue, ask.signal)
      const stepped = await step(crypto, ask, { newcomer, log, next })
      if (typeof stepped === 'string') return stepped
      ;({ outs, log } = stepped)
    }
  } finally {
    if (frames.closed() === null) frames.socket.close(1000)
  }
}

/** The signing key the checked log holds for an `acc`'s signer. */
function approverOf(log: Log, frame: Frame): Uint8Array | null {
  return frame.step === 'acc' ? (log.state?.devices.get(frame.signer)?.record.sign ?? null) : null
}
